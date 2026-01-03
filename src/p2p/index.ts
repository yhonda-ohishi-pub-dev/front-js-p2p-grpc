// P2P Client exports - re-export from cf-wbrtc-auth package

export { SignalingClient, WebRTCClient } from 'cf-wbrtc-auth';
export {
  DataChannelTransport,
  ReflectionClient,
  parseFileDescriptor,
  getFieldInfo,
  type ServiceInfo,
  type ListServicesResponse,
  type FileContainingSymbolResponse,
  type FileDescriptor,
  type MessageInfo,
  type FieldInfo,
  type EnumInfo,
  type ServiceDescriptor,
  type MethodDescriptor,
} from 'cf-wbrtc-auth/grpc';

// AppInfo type for app list
export interface AppInfo {
  appId: string;
  name: string;
  appName?: string;
  capabilities?: string[];
  status: 'online' | 'offline';
}
