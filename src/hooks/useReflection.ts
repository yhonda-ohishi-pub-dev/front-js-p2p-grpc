import { useCallback } from 'react';
import { ReflectionClient, parseFileDescriptor, type FileDescriptor } from '../p2p';
import {
  useReflectionStore,
  type DiscoveryResult,
  type DiscoveredService,
  type MethodInfo,
} from '../stores/reflectionStore';
import type { Transport } from './useP2PConnection';

export function useReflection() {
  const {
    discoveries,
    loading,
    errors,
    setDiscovery,
    setLoading,
    setError,
    clearDiscovery,
    getServicesForApp,
    getMethodsForApp,
    getFieldsForMessage,
    getFileDescriptors,
  } = useReflectionStore();

  const discoverServices = useCallback(
    async (appId: string, transport: Transport): Promise<DiscoveryResult> => {
      setLoading(appId, true);
      setError(appId, null);

      try {
        const client = new ReflectionClient(transport);
        const response = await client.listServices();

        // Fetch FileDescriptor for each service
        const fileDescriptors = new Map<string, FileDescriptor>();
        const services: DiscoveredService[] = [];

        for (const svc of response.services) {
          // Skip reflection service itself (external proto, not in GlobalFiles)
          if (svc.name.startsWith('grpc.reflection.')) {
            services.push({
              name: svc.name,
              methods: svc.methods.map((methodName) => ({
                name: methodName,
                fullPath: `/${svc.name}/${methodName}`,
                serviceName: svc.name,
                isStreaming: methodName.toLowerCase().includes('stream'),
              })),
            });
            continue;
          }

          try {
            // Get FileDescriptor for the service
            const fdResponse = await client.fileContainingSymbol(svc.name);
            const fd = parseFileDescriptor(fdResponse.fileDescriptorProto);
            fileDescriptors.set(svc.name, fd);

            // Find service descriptor to get method details
            const serviceDesc = fd.services.find(
              (s) => s.name === svc.name.split('.').pop() || s.fullName === svc.name
            );

            // Build methods with input/output types
            const methods: MethodInfo[] = svc.methods.map((methodName) => {
              const methodDesc = serviceDesc?.methods.find((m) => m.name === methodName);
              return {
                name: methodName,
                fullPath: `/${svc.name}/${methodName}`,
                serviceName: svc.name,
                isStreaming: methodDesc?.serverStreaming ?? methodName.toLowerCase().includes('stream'),
                inputType: methodDesc?.inputType,
                outputType: methodDesc?.outputType,
              };
            });

            services.push({
              name: svc.name,
              methods,
            });
          } catch (fdErr) {
            console.warn(`[useReflection] Failed to get FileDescriptor for ${svc.name}:`, fdErr);
            // Fallback to basic info without FileDescriptor
            services.push({
              name: svc.name,
              methods: svc.methods.map((methodName) => ({
                name: methodName,
                fullPath: `/${svc.name}/${methodName}`,
                serviceName: svc.name,
                isStreaming: methodName.toLowerCase().includes('stream'),
              })),
            });
          }
        }

        const result: DiscoveryResult = {
          services,
          fileDescriptors,
          timestamp: Date.now(),
        };

        setDiscovery(appId, result);
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Discovery failed';
        setError(appId, message);
        throw err;
      } finally {
        setLoading(appId, false);
      }
    },
    [setDiscovery, setLoading, setError]
  );

  return {
    discoveries,
    loading,
    errors,
    discoverServices,
    clearDiscovery,
    getServicesForApp,
    getMethodsForApp,
    getFieldsForMessage,
    getFileDescriptors,
  };
}
