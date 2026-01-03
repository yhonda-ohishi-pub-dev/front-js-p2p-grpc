import { create } from 'zustand';
import type { ServiceInfo, FileDescriptor, FieldInfo as GrpcFieldInfo } from '../p2p';

export interface MethodInfo {
  name: string;
  fullPath: string;
  serviceName: string;
  isStreaming: boolean;
  inputType?: string;
  outputType?: string;
}

export interface DiscoveredService {
  name: string;
  methods: MethodInfo[];
}

export interface DiscoveryResult {
  services: DiscoveredService[];
  fileDescriptors: Map<string, FileDescriptor>;
  timestamp: number;
}

// Re-export FieldInfo from grpc
export type { GrpcFieldInfo as FieldInfo };

interface ReflectionState {
  // Per-app discovered services
  discoveries: Map<string, DiscoveryResult>;

  // Loading state per app
  loading: Map<string, boolean>;

  // Error state per app
  errors: Map<string, string | null>;

  // Actions
  setDiscovery: (appId: string, result: DiscoveryResult) => void;
  setLoading: (appId: string, loading: boolean) => void;
  setError: (appId: string, error: string | null) => void;
  clearDiscovery: (appId: string) => void;

  // Selectors
  getServicesForApp: (appId: string) => DiscoveredService[];
  getMethodsForApp: (appId: string) => MethodInfo[];
  getFieldsForMessage: (appId: string, messageName: string) => GrpcFieldInfo[] | undefined;
  getFileDescriptors: (appId: string) => Map<string, FileDescriptor>;
}

/**
 * Convert ServiceInfo from reflection response to DiscoveredService
 */
function toDiscoveredService(service: ServiceInfo): DiscoveredService {
  return {
    name: service.name,
    methods: service.methods.map((methodName) => ({
      name: methodName,
      fullPath: `/${service.name}/${methodName}`,
      serviceName: service.name,
      // Heuristic: method name containing "Stream" is likely streaming
      isStreaming: methodName.toLowerCase().includes('stream'),
    })),
  };
}

export const useReflectionStore = create<ReflectionState>((set, get) => ({
  discoveries: new Map(),
  loading: new Map(),
  errors: new Map(),

  setDiscovery: (appId, result) =>
    set((state) => {
      const newDiscoveries = new Map(state.discoveries);
      newDiscoveries.set(appId, result);
      return { discoveries: newDiscoveries };
    }),

  setLoading: (appId, loading) =>
    set((state) => {
      const newLoading = new Map(state.loading);
      newLoading.set(appId, loading);
      return { loading: newLoading };
    }),

  setError: (appId, error) =>
    set((state) => {
      const newErrors = new Map(state.errors);
      newErrors.set(appId, error);
      return { errors: newErrors };
    }),

  clearDiscovery: (appId) =>
    set((state) => {
      const newDiscoveries = new Map(state.discoveries);
      const newLoading = new Map(state.loading);
      const newErrors = new Map(state.errors);
      newDiscoveries.delete(appId);
      newLoading.delete(appId);
      newErrors.delete(appId);
      return {
        discoveries: newDiscoveries,
        loading: newLoading,
        errors: newErrors,
      };
    }),

  getServicesForApp: (appId) => {
    const discovery = get().discoveries.get(appId);
    return discovery?.services ?? [];
  },

  getMethodsForApp: (appId) => {
    const services = get().getServicesForApp(appId);
    return services.flatMap((svc) => svc.methods);
  },

  getFieldsForMessage: (appId, messageName) => {
    const discovery = get().discoveries.get(appId);
    if (!discovery) return undefined;

    // Search through all file descriptors for the message
    for (const fd of discovery.fileDescriptors.values()) {
      // Try simple name first, then full name
      const message = fd.messages.find(
        (m) => m.name === messageName || m.fullName === messageName
      );
      if (message) {
        return message.fields;
      }
    }
    return undefined;
  },

  getFileDescriptors: (appId) => {
    const discovery = get().discoveries.get(appId);
    return discovery?.fileDescriptors ?? new Map();
  },
}));

export { toDiscoveredService };
