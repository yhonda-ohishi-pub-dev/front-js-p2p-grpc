import { useState, useCallback } from 'react';
import type { DataChannelTransport, CallOptions } from '../p2p';
import { GrpcError } from '../p2p';

interface GrpcCallState<T> {
  data: T | null;
  loading: boolean;
  error: GrpcError | Error | null;
}

export function useGrpcCall<Req, Resp>(
  getTransport: () => DataChannelTransport | null,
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

// Simple JSON-based serialization for convenience
export function jsonSerializer<T>(msg: T): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(msg));
}

export function jsonDeserializer<T>(data: Uint8Array): T {
  return JSON.parse(new TextDecoder().decode(data)) as T;
}
