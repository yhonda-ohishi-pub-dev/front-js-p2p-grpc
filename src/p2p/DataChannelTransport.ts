// gRPC-Web transport over WebRTC DataChannel

import { encodeRequest, decodeResponse, ResponseEnvelope, GrpcError, StatusCode } from './codec/envelope';

export interface CallOptions {
  timeout?: number;
  headers?: Record<string, string>;
}

export interface UnaryResponse<T> {
  message: T;
  headers: Record<string, string>;
  trailers: Record<string, string>;
}

interface PendingRequest {
  resolve: (response: ResponseEnvelope) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

let requestCounter = 0;

export class DataChannelTransport {
  private dataChannel: RTCDataChannel;
  private pendingRequests = new Map<string, PendingRequest>();
  private buffer = new Uint8Array(0);
  private closed = false;

  constructor(dataChannel: RTCDataChannel) {
    this.dataChannel = dataChannel;
    this.dataChannel.binaryType = 'arraybuffer';

    this.dataChannel.onmessage = (event) => {
      this.handleMessage(event.data);
    };

    this.dataChannel.onclose = () => {
      this.closed = true;
      // Reject all pending requests
      for (const [requestId, pending] of this.pendingRequests) {
        clearTimeout(pending.timeout);
        pending.reject(new Error('DataChannel closed'));
        this.pendingRequests.delete(requestId);
      }
    };
  }

  async unary<Req, Resp>(
    path: string,
    request: Req,
    serialize: (msg: Req) => Uint8Array,
    deserialize: (data: Uint8Array) => Resp,
    options?: CallOptions
  ): Promise<UnaryResponse<Resp>> {
    const requestId = `req-${Date.now()}-${++requestCounter}`;
    const timeout = options?.timeout ?? 30000;

    const headers: Record<string, string> = {
      'x-request-id': requestId,
      'content-type': 'application/grpc-web+proto',
      ...options?.headers,
    };

    const message = serialize(request);
    const envelope = encodeRequest({ path, headers, message });

    const response = await this.call(envelope, requestId, timeout);

    // Check for gRPC error
    const status = parseInt(response.trailers['grpc-status'] || '0', 10);
    if (status !== StatusCode.OK) {
      const message = response.trailers['grpc-message'] || 'Unknown error';
      throw new GrpcError(status, message, response.trailers);
    }

    if (response.messages.length === 0) {
      throw new GrpcError(StatusCode.INTERNAL, 'No response message received');
    }

    const responseMessage = deserialize(response.messages[0]);

    return {
      message: responseMessage,
      headers: response.headers,
      trailers: response.trailers,
    };
  }

  private call(data: Uint8Array, requestId: string, timeout: number): Promise<ResponseEnvelope> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new Error('DataChannel is closed'));
        return;
      }

      const timeoutId = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error('Request timeout'));
      }, timeout);

      this.pendingRequests.set(requestId, {
        resolve,
        reject,
        timeout: timeoutId,
      });

      this.dataChannel.send(data as unknown as ArrayBuffer);
    });
  }

  private handleMessage(data: ArrayBuffer): void {
    const chunk = new Uint8Array(data);

    // Append to buffer
    const newBuffer = new Uint8Array(this.buffer.length + chunk.length);
    newBuffer.set(this.buffer);
    newBuffer.set(chunk, this.buffer.length);
    this.buffer = newBuffer;

    // Try to decode response
    try {
      const response = decodeResponse(this.buffer);
      const requestId = response.headers['x-request-id'];

      if (requestId) {
        const pending = this.pendingRequests.get(requestId);
        if (pending) {
          clearTimeout(pending.timeout);
          this.pendingRequests.delete(requestId);
          pending.resolve(response);
          this.buffer = new Uint8Array(0);
        }
      }
    } catch {
      // Incomplete data, wait for more
    }
  }

  close(): void {
    this.closed = true;
    for (const [requestId, pending] of this.pendingRequests) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Transport closed'));
      this.pendingRequests.delete(requestId);
    }
    this.dataChannel.close();
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get pendingCount(): number {
    return this.pendingRequests.size;
  }

  get channel(): RTCDataChannel {
    return this.dataChannel;
  }
}
