import { useEffect, useRef, useCallback } from 'react';
import { SignalingClient, WebRTCClient } from '../p2p';
import { useP2PStore } from '../stores/p2pStore';
import { useAuthStore } from '../stores/authStore';

const SIGNALING_URL = import.meta.env.VITE_SIGNALING_URL || 'wss://cf-wbrtc-auth.m-tama-ramu.workers.dev/ws';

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
    if (!isAuthenticated) return;

    const signaling = new SignalingClient(SIGNALING_URL);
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
  const getTransport = useCallback((appId: string) => {
    return webrtcRef.current?.getTransport(appId) ?? null;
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
