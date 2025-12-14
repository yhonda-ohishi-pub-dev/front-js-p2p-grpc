/**
 * gRPC Streaming Transport
 *
 * Local implementation that extends cf-wbrtc-auth with server streaming support.
 */

export {
  StreamingTransport,
  GrpcError,
  StatusCode,
  type CallOptions,
  type UnaryResponse,
  type StreamingResponse,
} from './streaming-transport';

export {
  type RequestEnvelope,
  type ResponseEnvelope,
  encodeRequest,
  decodeResponse,
  isErrorResponse,
  getError,
  StreamFlag,
  type StreamMessage,
  decodeStreamMessage,
  isStreamMessage,
} from './codec/envelope';

export {
  type Frame,
  FRAME_DATA,
  FRAME_TRAILER,
  encodeFrame,
  decodeFrames,
  createDataFrame,
  createTrailerFrame,
  parseTrailers,
} from './codec/frame';
