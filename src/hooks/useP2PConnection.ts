import { useEffect, useRef, useCallback } from 'react';
import { SignalingClient, WebRTCClient } from '../p2p';
import { useP2PStore } from '../stores/p2pStore';
import { useAuthStore, authClient } from '../stores/authStore';

// Transport type returned by WebRTCClient.getTransport()
export type Transport = NonNullable<ReturnType<WebRTCClient['getTransport']>>;

export function useP2PConnection() {
  const signalingRef = useRef<SignalingClient | null>(null);
  const webrtcRef = useRef<WebRTCClient | null>(null);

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

    // Note: onDataChannelMessage is handled by WebRTCClient's internal DataChannelTransport
    // We only use this for non-gRPC messages (logging/debugging)
    webrtc.onDataChannelMessage = ({ appId, data }) => {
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

  // Get transport for gRPC calls
  // Uses WebRTCClient's internal DataChannelTransport which is already set up
  const getTransport = useCallback((appId: string): Transport | null => {
    const webrtc = webrtcRef.current;
    if (!webrtc) {
      console.log('[useP2PConnection] getTransport: webrtc not available');
      return null;
    }

    const transport = webrtc.getTransport(appId);
    if (!transport) {
      console.log('[useP2PConnection] getTransport: transport not available for', appId);
      return null;
    }

    console.log('[useP2PConnection] getTransport: returning transport for', appId);
    return transport;
  }, []);

  return {
    wsConnected,
    apps,
    connections,
    connectToApp,
    disconnectFromApp,
    sendMessage,
    getTransport,
  };
}
