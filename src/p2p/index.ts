// P2P Client exports - re-export from cf-wbrtc-auth package

export { SignalingClient, WebRTCClient } from 'cf-wbrtc-auth';

// AppInfo type for app list
export interface AppInfo {
  appId: string;
  name: string;
  capabilities?: string[];
  status: 'online' | 'offline';
}
