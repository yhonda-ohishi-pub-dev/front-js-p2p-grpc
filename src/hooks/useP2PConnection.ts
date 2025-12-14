import { useEffect, useRef, useCallback } from 'react';
import { SignalingClient, WebRTCClient } from '../p2p';
import { useP2PStore } from '../stores/p2pStore';
import { useAuthStore, authClient } from '../stores/authStore';
import { StreamingTransport } from '../api/grpc';

export function useP2PConnection() {
  const signalingRef = useRef<SignalingClient | null>(null);
  const webrtcRef = useRef<WebRTCClient | null>(null);
  const transportCacheRef = useRef<Map<string, StreamingTransport>>(new Map());

  const { isAuthenticated } = useAuthStore();
  const {
    wsConnected,
    apps,
    connections,
    setWsConnected,
    setWsError,
    setApps,
    updateAppStatus,
    setConnection,
    updateConnectionStatus,
    removeConnection,
    addMessage,
  } = useP2PStore();

  // Initialize signaling client
  useEffect(() => {
    console.log('[useP2PConnection] useEffect called, isAuthenticated:', isAuthenticated);

    if (!isAuthenticated) {
      console.log('[useP2PConnection] Not authenticated, skipping');
      return;
    }

    // Get WebSocket URL with token from AuthClient
    const wsUrl = authClient.getWebSocketUrl();
    console.log('[useP2PConnection] WebSocket URL:', wsUrl);
    const signaling = new SignalingClient(wsUrl);
    signalingRef.current = signaling;

    signaling.onConnected = () => {
      setWsConnected(true);
    };

    signaling.onDisconnected = () => {
      setWsConnected(false);
    };

    signaling.onError = (payload) => {
      setWsError(payload.message);
    };

    signaling.onAuthenticated = () => {
      // Request app list after authentication
      signaling.getApps();
    };

    signaling.onAuthError = (payload) => {
      setWsError(`Authentication failed: ${payload.error}`);
    };

    signaling.onAppsListReceived = (payload) => {
      setApps(payload.apps);
    };

    signaling.onAppStatus = (payload) => {
      updateAppStatus(payload.appId, payload.status);
    };

    // Initialize WebRTC client
    const webrtc = new WebRTCClient(signaling);
    webrtcRef.current = webrtc;

    webrtc.onDataChannelOpen = ({ appId }) => {
      updateConnectionStatus(appId, 'connected');
    };

    webrtc.onDataChannelClose = ({ appId }) => {
      removeConnection(appId);
    };

    // Note: We don't use onDataChannelMessage for gRPC transport
    // StreamingTransport adds its own listener via addEventListener
    // This callback is only for non-gRPC messages (if any)
    webrtc.onDataChannelMessage = ({ appId, data }) => {
      // Skip if this appId has a StreamingTransport (gRPC handles it)
      if (transportCacheRef.current.has(appId)) {
        return;
      }
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer);
      addMessage({ appId, direction: 'received', data: text });
    };

    webrtc.onConnectionStateChange = ({ appId, state }) => {
      if (state === 'failed') {
        updateConnectionStatus(appId, 'failed');
      }
    };

    webrtc.onError = ({ appId, message }) => {
      if (appId) {
        updateConnectionStatus(appId, 'failed');
      }
      console.error('WebRTC error:', message);
    };

    // Connect
    signaling.connect().catch((error) => {
      setWsError(error.message);
    });

    return () => {
      webrtc.disconnect();
      signaling.disconnect();
      signalingRef.current = null;
      webrtcRef.current = null;
    };
  }, [isAuthenticated, setWsConnected, setWsError, setApps, updateAppStatus, updateConnectionStatus, removeConnection, addMessage]);

  // Connect to app
  const connectToApp = useCallback(async (appId: string) => {
    const webrtc = webrtcRef.current;
    if (!webrtc) return;

    setConnection(appId, {
      appId,
      status: 'connecting',
      dataChannelState: null,
    });

    try {
      await webrtc.connectToApp(appId);
    } catch (error) {
      updateConnectionStatus(appId, 'failed');
      throw error;
    }
  }, [setConnection, updateConnectionStatus]);

  // Disconnect from app
  const disconnectFromApp = useCallback((appId: string) => {
    const webrtc = webrtcRef.current;
    if (!webrtc) return;

    webrtc.disconnect(appId);
    removeConnection(appId);
  }, [removeConnection]);

  // Send message
  const sendMessage = useCallback((appId: string, data: string) => {
    const webrtc = webrtcRef.current;
    if (!webrtc) return;

    webrtc.sendMessage(appId, data);
    addMessage({ appId, direction: 'sent', data });
  }, [addMessage]);

  // Get transport for gRPC calls (returns StreamingTransport)
  // Uses a dedicated 'stream' DataChannel to avoid conflicts with the default 'data' channel
  const getTransport = useCallback((appId: string): StreamingTransport | null => {
    // Check cache first
    const cached = transportCacheRef.current.get(appId);
    if (cached && !cached.isClosed) {
      console.log('[useP2PConnection] getTransport: returning cached transport for', appId);
      return cached;
    }

    // Return null for now - use getTransportAsync for new connections
    const webrtc = webrtcRef.current;
    if (!webrtc) return null;

    // Check if main data channel is open (indicates connection is established)
    const mainChannel = webrtc.getDataChannel(appId);
    if (!mainChannel || mainChannel.readyState !== 'open') {
      return null;
    }

    // For sync access, return null - caller should use getTransportAsync
    console.log('[useP2PConnection] getTransport: no cached transport, use getTransportAsync');
    return null;
  }, []);

  // Async version that creates a dedicated 'stream' DataChannel
  const getTransportAsync = useCallback(async (appId: string): Promise<StreamingTransport | null> => {
    // Check cache first
    const cached = transportCacheRef.current.get(appId);
    if (cached && !cached.isClosed) {
      console.log('[useP2PConnection] getTransportAsync: returning cached transport for', appId);
      return cached;
    }

    const webrtc = webrtcRef.current;
    if (!webrtc) return null;

    try {
      // Create a dedicated 'stream' DataChannel for StreamingTransport
      console.log('[useP2PConnection] getTransportAsync: creating stream DataChannel for', appId);
      const streamChannel = await webrtc.createDataChannel(appId, 'stream');

      // Create StreamingTransport with the dedicated channel
      console.log('[useP2PConnection] getTransportAsync: creating StreamingTransport for', appId);
      const transport = new StreamingTransport(streamChannel);
      transportCacheRef.current.set(appId, transport);
      return transport;
    } catch (error) {
      console.error('[useP2PConnection] getTransportAsync: failed to create stream channel', error);
      return null;
    }
  }, []);

  return {
    wsConnected,
    apps,
    connections,
    connectToApp,
    disconnectFromApp,
    sendMessage,
    getTransport,
    getTransportAsync,
  };
}
