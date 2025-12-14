// WebSocket Signaling Client for WebRTC connection establishment

export interface AuthOkPayload {
  userId: string;
  type: 'browser' | 'app';
}

export interface AuthErrorPayload {
  error: string;
}

export interface AppInfo {
  appId: string;
  name: string;
  capabilities: string[];
  status: 'online' | 'offline';
}

export interface AppStatusPayload {
  appId: string;
  status: 'online' | 'offline';
}

export interface AppsListPayload {
  apps: AppInfo[];
}

export interface OfferPayload {
  sdp: string;
  appId: string;
  requestId?: string;
}

export interface AnswerPayload {
  sdp: string;
  appId: string;
}

export interface IcePayload {
  candidate: RTCIceCandidateInit;
  appId?: string;
}

export interface ErrorPayload {
  message: string;
}

interface Message {
  type: string;
  payload?: unknown;
}

export class SignalingClient {
  private ws: WebSocket | null = null;
  private url: string;
  private token?: string;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

  // Event callbacks
  onAuthenticated: ((payload: AuthOkPayload) => void) | null = null;
  onAuthError: ((payload: AuthErrorPayload) => void) | null = null;
  onAppStatus: ((payload: AppStatusPayload) => void) | null = null;
  onAppsListReceived: ((payload: AppsListPayload) => void) | null = null;
  onOffer: ((payload: OfferPayload) => void) | null = null;
  onAnswer: ((payload: AnswerPayload) => void) | null = null;
  onIce: ((payload: IcePayload) => void) | null = null;
  onConnected: (() => void) | null = null;
  onDisconnected: (() => void) | null = null;
  onError: ((payload: ErrorPayload) => void) | null = null;

  constructor(url: string, token?: string) {
    this.url = url;
    this.token = token;
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        // Add token to URL if provided
        const wsUrl = this.token ? `${this.url}?token=${encodeURIComponent(this.token)}` : this.url;
        this.ws = new WebSocket(wsUrl);

        this.ws.onopen = () => {
          this.reconnectAttempts = 0;
          this.onConnected?.();

          // Send auth message
          this.send({ type: 'auth', payload: { token: this.token || null } });
          resolve();
        };

        this.ws.onclose = () => {
          this.onDisconnected?.();
          this.scheduleReconnect();
        };

        this.ws.onerror = () => {
          this.onError?.({ message: 'WebSocket error' });
          reject(new Error('WebSocket connection failed'));
        };

        this.ws.onmessage = (event) => {
          this.handleMessage(event.data);
        };
      } catch (error) {
        reject(error);
      }
    });
  }

  disconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  updateToken(token: string): void {
    this.token = token;
  }

  // Send offer to a specific app
  sendOffer(targetAppId: string, sdp: string): void {
    this.send({
      type: 'offer',
      payload: { sdp, targetAppId },
    });
  }

  // Send answer back
  sendAnswer(sdp: string, targetAppId?: string): void {
    this.send({
      type: 'answer',
      payload: { sdp, targetAppId },
    });
  }

  // Send ICE candidate
  sendIce(candidate: RTCIceCandidate, targetAppId?: string): void {
    this.send({
      type: 'ice',
      payload: {
        candidate: candidate.toJSON(),
        targetAppId,
      },
    });
  }

  // Request list of available apps
  getApps(): void {
    this.send({ type: 'get_apps' });
  }

  private send(message: Message): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private handleMessage(data: string): void {
    try {
      const message = JSON.parse(data) as Message;

      switch (message.type) {
        case 'auth_ok':
          this.onAuthenticated?.(message.payload as AuthOkPayload);
          break;
        case 'auth_error':
          this.onAuthError?.(message.payload as AuthErrorPayload);
          break;
        case 'app_status':
          this.onAppStatus?.(message.payload as AppStatusPayload);
          break;
        case 'apps_list':
          this.onAppsListReceived?.(message.payload as AppsListPayload);
          break;
        case 'offer':
          this.onOffer?.(message.payload as OfferPayload);
          break;
        case 'answer':
          this.onAnswer?.(message.payload as AnswerPayload);
          break;
        case 'ice':
          this.onIce?.(message.payload as IcePayload);
          break;
        case 'error':
          this.onError?.(message.payload as ErrorPayload);
          break;
      }
    } catch (error) {
      console.error('Failed to parse message:', error);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Max reconnection attempts reached');
      return;
    }

    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
    this.reconnectAttempts++;

    this.reconnectTimeout = setTimeout(() => {
      this.connect().catch(console.error);
    }, delay);
  }
}
