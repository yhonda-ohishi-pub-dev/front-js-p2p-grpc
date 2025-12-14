import { useState, useCallback } from 'react';
import { StreamingTransport, GrpcError, type CallOptions, type StreamingResponse } from '../api/grpc';

interface GrpcCallState<T> {
  data: T | null;
  loading: boolean;
  error: GrpcError | Error | null;
}

export function useGrpcCall<Req, Resp>(
  getTransport: () => StreamingTransport | null,
  path: string,
  serialize: (msg: Req) => Uint8Array,
  deserialize: (data: Uint8Array) => Resp
) {
  const [state, setState] = useState<GrpcCallState<Resp>>({
    data: null,
    loading: false,
    error: null,
  });

  const call = useCallback(
    async (request: Req, options?: CallOptions): Promise<Resp> => {
      const transport = getTransport();
      if (!transport) {
        throw new Error('Transport not available');
      }

      setState({ data: null, loading: true, error: null });

      try {
        const response = await transport.unary(path, request, serialize, deserialize, options);
        setState({ data: response.message, loading: false, error: null });
        return response.message;
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        setState({ data: null, loading: false, error: err });
        throw err;
      }
    },
    [getTransport, path, serialize, deserialize]
  );

  const reset = useCallback(() => {
    setState({ data: null, loading: false, error: null });
  }, []);

  return {
    ...state,
    call,
    reset,
  };
}

// Streaming call state
interface StreamingCallState<T> {
  messages: T[];
  loading: boolean;
  error: GrpcError | Error | null;
  progress: {
    current: number;
    total: number;
  } | null;
}

export function useStreamingCall<Req, Resp>(
  getTransport: () => StreamingTransport | null,
  path: string,
  serialize: (msg: Req) => Uint8Array,
  deserialize: (data: Uint8Array) => Resp
) {
  const [state, setState] = useState<StreamingCallState<Resp>>({
    messages: [],
    loading: false,
    error: null,
    progress: null,
  });

  const [abortController, setAbortController] = useState<{ abort: boolean } | null>(null);

  const call = useCallback(
    async (
      request: Req,
      options?: CallOptions & {
        onMessage?: (message: Resp, index: number) => void;
        onProgress?: (current: number, total: number) => void;
      }
    ): Promise<Resp[]> => {
      const transport = getTransport();
      if (!transport) {
        throw new Error('Transport not available');
      }

      const controller = { abort: false };
      setAbortController(controller);

      setState({ messages: [], loading: true, error: null, progress: null });

      try {
        const stream: StreamingResponse<Resp> = transport.serverStreaming(
          path,
          request,
          serialize,
          deserialize,
          options
        );

        const messages: Resp[] = [];
        let index = 0;

        for await (const message of stream.messages) {
          if (controller.abort) {
            break;
          }

          messages.push(message);
          options?.onMessage?.(message, index);

          // Update state with new message
          setState((prev) => ({
            ...prev,
            messages: [...prev.messages, message],
          }));

          index++;
        }

        setState((prev) => ({ ...prev, loading: false }));
        setAbortController(null);
        return messages;
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        setState((prev) => ({ ...prev, loading: false, error: err }));
        setAbortController(null);
        throw err;
      }
    },
    [getTransport, path, serialize, deserialize]
  );

  const abort = useCallback(() => {
    if (abortController) {
      abortController.abort = true;
    }
  }, [abortController]);

  const reset = useCallback(() => {
    setState({ messages: [], loading: false, error: null, progress: null });
  }, []);

  return {
    ...state,
    call,
    abort,
    reset,
  };
}

// Simple JSON-based serialization for convenience
export function jsonSerializer<T>(msg: T): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(msg));
}

export function jsonDeserializer<T>(data: Uint8Array): T {
  return JSON.parse(new TextDecoder().decode(data)) as T;
}

export { GrpcError };
