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

export { GrpcWebTransport, type GrpcWebTransportOptions } from './grpc-web-transport';
export {
  GrpcWebReflectionClient,
  type ServiceInfo as GrpcWebServiceInfo,
  type ServiceDescriptor as GrpcWebServiceDescriptor,
  type MethodDescriptor as GrpcWebMethodDescriptor,
  type MessageDescriptor as GrpcWebMessageDescriptor,
  type FieldDescriptor as GrpcWebFieldDescriptor,
  type ListServicesResponse as GrpcWebListServicesResponse,
  type ListServicesWithDetailsResponse as GrpcWebListServicesWithDetailsResponse,
  type FileContainingSymbolResponse as GrpcWebFileContainingSymbolResponse,
} from './grpc-web-reflection';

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
