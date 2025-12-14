import { create } from 'zustand';
import type { AppInfo } from '../p2p';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'failed';

interface AppConnection {
  appId: string;
  status: ConnectionStatus;
  dataChannelState: RTCDataChannelState | null;
}

interface MessageLog {
  id: string;
  appId: string;
  direction: 'sent' | 'received';
  data: string;
  timestamp: Date;
}

interface P2PState {
  // WebSocket connection
  wsConnected: boolean;
  wsError: string | null;

  // Available apps
  apps: AppInfo[];

  // Active connections
  connections: Map<string, AppConnection>;

  // Message log
  messages: MessageLog[];

  // Actions
  setWsConnected: (connected: boolean) => void;
  setWsError: (error: string | null) => void;
  setApps: (apps: AppInfo[]) => void;
  updateAppStatus: (appId: string, status: 'online' | 'offline') => void;
  setConnection: (appId: string, connection: AppConnection) => void;
  updateConnectionStatus: (appId: string, status: ConnectionStatus) => void;
  removeConnection: (appId: string) => void;
  addMessage: (message: Omit<MessageLog, 'id' | 'timestamp'>) => void;
  clearMessages: () => void;
}

export const useP2PStore = create<P2PState>((set) => ({
  wsConnected: false,
  wsError: null,
  apps: [],
  connections: new Map(),
  messages: [],

  setWsConnected: (connected) => set({ wsConnected: connected, wsError: null }),

  setWsError: (error) => set({ wsError: error }),

  setApps: (apps) => set({ apps }),

  updateAppStatus: (appId, status) =>
    set((state) => ({
      apps: state.apps.map((app) =>
        app.appId === appId ? { ...app, status } : app
      ),
    })),

  setConnection: (appId, connection) =>
    set((state) => {
      const newConnections = new Map(state.connections);
      newConnections.set(appId, connection);
      return { connections: newConnections };
    }),

  updateConnectionStatus: (appId, status) =>
    set((state) => {
      const connection = state.connections.get(appId);
      if (!connection) return state;
      const newConnections = new Map(state.connections);
      newConnections.set(appId, { ...connection, status });
      return { connections: newConnections };
    }),

  removeConnection: (appId) =>
    set((state) => {
      const newConnections = new Map(state.connections);
      newConnections.delete(appId);
      return { connections: newConnections };
    }),

  addMessage: (message) =>
    set((state) => ({
      messages: [
        ...state.messages,
        {
          ...message,
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          timestamp: new Date(),
        },
      ].slice(-100), // Keep last 100 messages
    })),

  clearMessages: () => set({ messages: [] }),
}));
