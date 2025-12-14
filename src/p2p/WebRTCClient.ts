// WebRTC Client for P2P connections

import { SignalingClient, AnswerPayload, IcePayload } from './SignalingClient';
import { DataChannelTransport } from './DataChannelTransport';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

interface PeerConnection {
  pc: RTCPeerConnection;
  dataChannel: RTCDataChannel;
  transport: DataChannelTransport | null;
  appId: string;
}

export class WebRTCClient {
  private signalingClient: SignalingClient;
  private iceServers: RTCIceServer[];
  private peerConnections = new Map<string, PeerConnection>();

  // Event callbacks
  onDataChannelOpen: ((event: { appId: string }) => void) | null = null;
  onDataChannelClose: ((event: { appId: string }) => void) | null = null;
  onDataChannelMessage: ((event: { appId: string; data: ArrayBuffer | string }) => void) | null = null;
  onConnectionStateChange: ((event: { appId: string; state: RTCPeerConnectionState }) => void) | null = null;
  onError: ((event: { appId?: string; message: string }) => void) | null = null;

  constructor(signalingClient: SignalingClient, iceServers?: RTCIceServer[]) {
    this.signalingClient = signalingClient;
    this.iceServers = iceServers || DEFAULT_ICE_SERVERS;

    // Set up signaling event handlers
    this.signalingClient.onAnswer = (payload) => this.handleAnswer(payload);
    this.signalingClient.onIce = (payload) => this.handleIce(payload);
  }

  async connectToApp(appId: string): Promise<RTCDataChannel> {
    return new Promise((resolve, reject) => {
      // Create peer connection
      const pc = new RTCPeerConnection({
        iceServers: this.iceServers,
      });

      // Create data channel
      const dataChannel = pc.createDataChannel('data', {
        ordered: true,
      });
      dataChannel.binaryType = 'arraybuffer';

      const peerConnection: PeerConnection = {
        pc,
        dataChannel,
        transport: null,
        appId,
      };

      this.peerConnections.set(appId, peerConnection);

      // Connection timeout
      const timeout = setTimeout(() => {
        reject(new Error('Data channel connection timeout'));
        this.disconnect(appId);
      }, 30000);

      // Handle ICE candidates
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          this.signalingClient.sendIce(event.candidate, appId);
        }
      };

      // Handle connection state changes
      pc.onconnectionstatechange = () => {
        this.onConnectionStateChange?.({ appId, state: pc.connectionState });

        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          this.closePeerConnection(appId);
        }
      };

      // Handle data channel events
      dataChannel.onopen = () => {
        clearTimeout(timeout);
        peerConnection.transport = new DataChannelTransport(dataChannel);
        this.onDataChannelOpen?.({ appId });
        resolve(dataChannel);
      };

      dataChannel.onclose = () => {
        this.onDataChannelClose?.({ appId });
        this.closePeerConnection(appId);
      };

      dataChannel.onmessage = (event) => {
        this.onDataChannelMessage?.({ appId, data: event.data });
      };

      dataChannel.onerror = () => {
        this.onError?.({ appId, message: 'DataChannel error' });
      };

      // Create and send offer
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          if (pc.localDescription) {
            this.signalingClient.sendOffer(appId, pc.localDescription.sdp);
          }
        })
        .catch((error) => {
          clearTimeout(timeout);
          reject(error);
          this.disconnect(appId);
        });
    });
  }

  disconnect(appId?: string): void {
    if (appId) {
      this.closePeerConnection(appId);
    } else {
      // Disconnect all
      for (const id of this.peerConnections.keys()) {
        this.closePeerConnection(id);
      }
    }
  }

  sendMessage(appId: string, data: string | ArrayBuffer): void {
    const peerConnection = this.peerConnections.get(appId);
    if (peerConnection?.dataChannel.readyState === 'open') {
      peerConnection.dataChannel.send(data as ArrayBuffer);
    }
  }

  getConnectionState(appId: string): RTCPeerConnectionState | null {
    return this.peerConnections.get(appId)?.pc.connectionState ?? null;
  }

  getDataChannelState(appId: string): RTCDataChannelState | null {
    return this.peerConnections.get(appId)?.dataChannel.readyState ?? null;
  }

  getConnectedApps(): string[] {
    return Array.from(this.peerConnections.keys()).filter(
      (appId) => this.peerConnections.get(appId)?.dataChannel.readyState === 'open'
    );
  }

  getTransport(appId: string): DataChannelTransport | null {
    return this.peerConnections.get(appId)?.transport ?? null;
  }

  getDataChannel(appId: string): RTCDataChannel | null {
    return this.peerConnections.get(appId)?.dataChannel ?? null;
  }

  private handleAnswer(payload: AnswerPayload): void {
    const peerConnection = this.peerConnections.get(payload.appId);
    if (peerConnection) {
      const answer = new RTCSessionDescription({
        type: 'answer',
        sdp: payload.sdp,
      });
      peerConnection.pc.setRemoteDescription(answer).catch((error) => {
        this.onError?.({ appId: payload.appId, message: `Failed to set remote description: ${error.message}` });
      });
    }
  }

  private handleIce(payload: IcePayload): void {
    const appId = payload.appId;
    if (!appId) return;

    const peerConnection = this.peerConnections.get(appId);
    if (peerConnection && payload.candidate) {
      const candidate = new RTCIceCandidate(payload.candidate);
      peerConnection.pc.addIceCandidate(candidate).catch((error) => {
        this.onError?.({ appId, message: `Failed to add ICE candidate: ${error.message}` });
      });
    }
  }

  private closePeerConnection(appId: string): void {
    const peerConnection = this.peerConnections.get(appId);
    if (peerConnection) {
      peerConnection.transport?.close();
      peerConnection.dataChannel.close();
      peerConnection.pc.close();
      this.peerConnections.delete(appId);
    }
  }
}
