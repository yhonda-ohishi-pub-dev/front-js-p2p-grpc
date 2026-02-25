/**
 * gRPC Reflection Client for gRPC-Web Transport
 *
 * Implements the grpc.reflection.v1alpha.ServerReflection service
 * using gRPC-Web over HTTP/HTTPS.
 */

import { GrpcWebTransport } from './grpc-web-transport';

// Method info with input/output types
export interface MethodDescriptor {
  name: string;
  inputType?: string;
  outputType?: string;
  clientStreaming?: boolean;
  serverStreaming?: boolean;
}

// Service info returned by ListServices
export interface ServiceInfo {
  name: string;
  methods: string[];
}

// Extended service info with method details
export interface ServiceDescriptor {
  name: string;
  methods: MethodDescriptor[];
}

// Field info for a message type
export interface FieldDescriptor {
  name: string;
  number: number;
  type: string;  // TYPE_STRING, TYPE_INT32, etc.
  typeName?: string;  // For message/enum types
  label: string;  // LABEL_OPTIONAL, LABEL_REQUIRED, LABEL_REPEATED
  jsonName?: string;
}

// Message info
export interface MessageDescriptor {
  name: string;
  fullName: string;
  fields: FieldDescriptor[];
}

// Response from ListServices
export interface ListServicesResponse {
  services: ServiceInfo[];
}

// Extended response with full descriptors
export interface ListServicesWithDetailsResponse {
  services: ServiceDescriptor[];
  messages: Map<string, MessageDescriptor>;
}

// Response from FileContainingSymbol
export interface FileContainingSymbolResponse {
  fileDescriptorProto: Uint8Array;
}

// Reflection request/response protos (simplified)
// grpc.reflection.v1alpha.ServerReflectionRequest
interface ServerReflectionRequest {
  host?: string;
  listServices?: string;
  fileContainingSymbol?: string;
  fileByFilename?: string;
}

// Helper to encode varint
function encodeVarint(value: number): number[] {
  const result: number[] = [];
  let v = value >>> 0;
  while (v > 0x7f) {
    result.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  result.push(v);
  return result;
}

// Helper to encode a string field in protobuf
function encodeStringField(fieldNumber: number, value: string): Uint8Array {
  const encoder = new TextEncoder();
  const stringBytes = encoder.encode(value);
  const tag = (fieldNumber << 3) | 2; // wire type 2 = length-delimited
  const tagBytes = encodeVarint(tag);
  const lengthBytes = encodeVarint(stringBytes.length);
  const result = new Uint8Array(tagBytes.length + lengthBytes.length + stringBytes.length);
  let offset = 0;
  for (const b of tagBytes) result[offset++] = b;
  for (const b of lengthBytes) result[offset++] = b;
  result.set(stringBytes, offset);
  return result;
}

// Encode ServerReflectionRequest to protobuf
function encodeReflectionRequest(request: ServerReflectionRequest): Uint8Array {
  const parts: Uint8Array[] = [];

  // field 1: host (string)
  if (request.host) {
    parts.push(encodeStringField(1, request.host));
  }

  // field 3: file_by_filename (string) - oneof
  if (request.fileByFilename) {
    parts.push(encodeStringField(3, request.fileByFilename));
  }

  // field 4: file_containing_symbol (string) - oneof
  if (request.fileContainingSymbol) {
    parts.push(encodeStringField(4, request.fileContainingSymbol));
  }

  // field 7: list_services (string) - oneof
  if (request.listServices !== undefined) {
    parts.push(encodeStringField(7, request.listServices));
  }

  // Combine all parts
  const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

// Helper to read varint from buffer
function readVarint(data: Uint8Array, offset: number): [number, number] {
  let result = 0;
  let shift = 0;
  let b: number;
  let pos = offset;

  do {
    if (pos >= data.length) throw new Error('Unexpected end of buffer reading varint');
    b = data[pos++];
    result |= (b & 0x7f) << shift;
    shift += 7;
  } while (b >= 0x80);

  return [result >>> 0, pos];
}

// Decode ServerReflectionResponse from protobuf
interface DecodedReflectionResponse {
  listServicesResponse?: {
    services: Array<{ name: string }>;
  };
  fileDescriptorResponse?: {
    fileDescriptorProto: Uint8Array[];
  };
  errorResponse?: {
    errorCode: number;
    errorMessage: string;
  };
}

function decodeReflectionResponse(data: Uint8Array): DecodedReflectionResponse {
  const result: DecodedReflectionResponse = {};
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    switch (wireType) {
      case 0: { // Varint
        const [, o] = readVarint(data, offset);
        offset = o;
        break;
      }
      case 1: { // 64-bit
        offset += 8;
        break;
      }
      case 2: { // Length-delimited
        const [length, o] = readVarint(data, offset);
        offset = o;
        const fieldData = data.slice(offset, offset + length);
        offset += length;

        // field 6: list_services_response
        if (fieldNumber === 6) {
          result.listServicesResponse = decodeListServicesResponse(fieldData);
        }
        // field 4: file_descriptor_response
        else if (fieldNumber === 4) {
          result.fileDescriptorResponse = decodeFileDescriptorResponse(fieldData);
        }
        // field 7: error_response
        else if (fieldNumber === 7) {
          result.errorResponse = decodeErrorResponse(fieldData);
        }
        break;
      }
      case 5: { // 32-bit
        offset += 4;
        break;
      }
      default:
        throw new Error(`Unknown wire type: ${wireType}`);
    }
  }

  return result;
}

function decodeListServicesResponse(data: Uint8Array): { services: Array<{ name: string }> } {
  const services: Array<{ name: string }> = [];
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: service (repeated ServiceResponse)
      if (fieldNumber === 1) {
        const service = decodeServiceResponse(fieldData);
        services.push(service);
      }
    } else {
      // Skip other fields
      if (wireType === 0) {
        const [, o] = readVarint(data, offset);
        offset = o;
      } else if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { services };
}

function decodeServiceResponse(data: Uint8Array): { name: string } {
  let name = '';
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: name (string)
      if (fieldNumber === 1) {
        name = new TextDecoder().decode(fieldData);
      }
    } else {
      if (wireType === 0) {
        const [, o] = readVarint(data, offset);
        offset = o;
      } else if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { name };
}

function decodeFileDescriptorResponse(data: Uint8Array): { fileDescriptorProto: Uint8Array[] } {
  const fileDescriptorProto: Uint8Array[] = [];
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: file_descriptor_proto (repeated bytes)
      if (fieldNumber === 1) {
        fileDescriptorProto.push(fieldData);
      }
    } else {
      if (wireType === 0) {
        const [, o] = readVarint(data, offset);
        offset = o;
      } else if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { fileDescriptorProto };
}

function decodeErrorResponse(data: Uint8Array): { errorCode: number; errorMessage: string } {
  let errorCode = 0;
  let errorMessage = '';
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 0) {
      const [value, o] = readVarint(data, offset);
      offset = o;
      // field 1: error_code (int32)
      if (fieldNumber === 1) {
        errorCode = value;
      }
    } else if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 2: error_message (string)
      if (fieldNumber === 2) {
        errorMessage = new TextDecoder().decode(fieldData);
      }
    } else {
      if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { errorCode, errorMessage };
}

// Decode FileDescriptorProto to extract service methods and messages
interface FileDescriptorProto {
  name?: string;
  package?: string;
  services: Array<{
    name: string;
    methods: Array<{
      name: string;
      inputType?: string;
      outputType?: string;
      clientStreaming?: boolean;
      serverStreaming?: boolean;
    }>;
  }>;
  messages: Array<{
    name: string;
    fields: Array<{
      name: string;
      number: number;
      type: number;
      typeName?: string;
      label: number;
      jsonName?: string;
    }>;
  }>;
}

// Proto field type names
const PROTO_TYPE_NAMES: Record<number, string> = {
  1: 'TYPE_DOUBLE',
  2: 'TYPE_FLOAT',
  3: 'TYPE_INT64',
  4: 'TYPE_UINT64',
  5: 'TYPE_INT32',
  6: 'TYPE_FIXED64',
  7: 'TYPE_FIXED32',
  8: 'TYPE_BOOL',
  9: 'TYPE_STRING',
  10: 'TYPE_GROUP',
  11: 'TYPE_MESSAGE',
  12: 'TYPE_BYTES',
  13: 'TYPE_UINT32',
  14: 'TYPE_ENUM',
  15: 'TYPE_SFIXED32',
  16: 'TYPE_SFIXED64',
  17: 'TYPE_SINT32',
  18: 'TYPE_SINT64',
};

// Proto label names
const PROTO_LABEL_NAMES: Record<number, string> = {
  1: 'LABEL_OPTIONAL',
  2: 'LABEL_REQUIRED',
  3: 'LABEL_REPEATED',
};

function decodeFileDescriptorProto(data: Uint8Array): FileDescriptorProto {
  const result: FileDescriptorProto = { services: [], messages: [] };
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: name (string)
      if (fieldNumber === 1) {
        result.name = new TextDecoder().decode(fieldData);
      }
      // field 2: package (string)
      else if (fieldNumber === 2) {
        result.package = new TextDecoder().decode(fieldData);
      }
      // field 4: message_type (repeated DescriptorProto)
      else if (fieldNumber === 4) {
        const message = decodeDescriptorProto(fieldData);
        result.messages.push(message);
      }
      // field 6: service (repeated ServiceDescriptorProto)
      else if (fieldNumber === 6) {
        const service = decodeServiceDescriptorProto(fieldData);
        result.services.push(service);
      }
    } else {
      if (wireType === 0) {
        const [, o] = readVarint(data, offset);
        offset = o;
      } else if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return result;
}

// Decode DescriptorProto (message type)
function decodeDescriptorProto(data: Uint8Array): {
  name: string;
  fields: Array<{
    name: string;
    number: number;
    type: number;
    typeName?: string;
    label: number;
    jsonName?: string;
  }>;
} {
  let name = '';
  const fields: Array<{
    name: string;
    number: number;
    type: number;
    typeName?: string;
    label: number;
    jsonName?: string;
  }> = [];
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: name (string)
      if (fieldNumber === 1) {
        name = new TextDecoder().decode(fieldData);
      }
      // field 2: field (repeated FieldDescriptorProto)
      else if (fieldNumber === 2) {
        const field = decodeFieldDescriptorProto(fieldData);
        fields.push(field);
      }
    } else {
      if (wireType === 0) {
        const [, o] = readVarint(data, offset);
        offset = o;
      } else if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { name, fields };
}

// Decode FieldDescriptorProto
function decodeFieldDescriptorProto(data: Uint8Array): {
  name: string;
  number: number;
  type: number;
  typeName?: string;
  label: number;
  jsonName?: string;
} {
  let name = '';
  let number = 0;
  let type = 0;
  let typeName: string | undefined;
  let label = 1; // Default: LABEL_OPTIONAL
  let jsonName: string | undefined;
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 0) {
      const [value, o] = readVarint(data, offset);
      offset = o;
      // field 3: number (int32)
      if (fieldNumber === 3) {
        number = value;
      }
      // field 4: label (Label enum)
      else if (fieldNumber === 4) {
        label = value;
      }
      // field 5: type (Type enum)
      else if (fieldNumber === 5) {
        type = value;
      }
    } else if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: name (string)
      if (fieldNumber === 1) {
        name = new TextDecoder().decode(fieldData);
      }
      // field 6: type_name (string)
      else if (fieldNumber === 6) {
        typeName = new TextDecoder().decode(fieldData);
      }
      // field 10: json_name (string)
      else if (fieldNumber === 10) {
        jsonName = new TextDecoder().decode(fieldData);
      }
    } else {
      if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { name, number, type, typeName, label, jsonName };
}

function decodeServiceDescriptorProto(data: Uint8Array): {
  name: string;
  methods: Array<{
    name: string;
    inputType?: string;
    outputType?: string;
    clientStreaming?: boolean;
    serverStreaming?: boolean;
  }>;
} {
  let name = '';
  const methods: Array<{
    name: string;
    inputType?: string;
    outputType?: string;
    clientStreaming?: boolean;
    serverStreaming?: boolean;
  }> = [];
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: name (string)
      if (fieldNumber === 1) {
        name = new TextDecoder().decode(fieldData);
      }
      // field 2: method (repeated MethodDescriptorProto)
      else if (fieldNumber === 2) {
        const method = decodeMethodDescriptorProto(fieldData);
        methods.push(method);
      }
    } else {
      if (wireType === 0) {
        const [, o] = readVarint(data, offset);
        offset = o;
      } else if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { name, methods };
}

function decodeMethodDescriptorProto(data: Uint8Array): {
  name: string;
  inputType?: string;
  outputType?: string;
  clientStreaming?: boolean;
  serverStreaming?: boolean;
} {
  let name = '';
  let inputType: string | undefined;
  let outputType: string | undefined;
  let clientStreaming = false;
  let serverStreaming = false;
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 0) {
      const [value, o] = readVarint(data, offset);
      offset = o;
      // field 5: client_streaming (bool)
      if (fieldNumber === 5) {
        clientStreaming = value !== 0;
      }
      // field 6: server_streaming (bool)
      else if (fieldNumber === 6) {
        serverStreaming = value !== 0;
      }
    } else if (wireType === 2) {
      const [length, o] = readVarint(data, offset);
      offset = o;
      const fieldData = data.slice(offset, offset + length);
      offset += length;

      // field 1: name (string)
      if (fieldNumber === 1) {
        name = new TextDecoder().decode(fieldData);
      }
      // field 2: input_type (string)
      else if (fieldNumber === 2) {
        inputType = new TextDecoder().decode(fieldData);
      }
      // field 3: output_type (string)
      else if (fieldNumber === 3) {
        outputType = new TextDecoder().decode(fieldData);
      }
    } else {
      if (wireType === 1) {
        offset += 8;
      } else if (wireType === 5) {
        offset += 4;
      }
    }
  }

  return { name, inputType, outputType, clientStreaming, serverStreaming };
}

/**
 * gRPC Reflection Client for gRPC-Web Transport
 */
export class GrpcWebReflectionClient {
  private transport: GrpcWebTransport;
  private reflectionPaths = [
    '/grpc.reflection.v1.ServerReflection/ServerReflectionInfo',
    '/grpc.reflection.v1alpha.ServerReflection/ServerReflectionInfo',
  ];

  constructor(transport: GrpcWebTransport) {
    this.transport = transport;
  }

  /**
   * Try calling reflection with multiple paths (v1 and v1alpha)
   */
  private async callReflection(request: ServerReflectionRequest): Promise<DecodedReflectionResponse> {
    let lastError: Error | null = null;

    for (const path of this.reflectionPaths) {
      try {
        console.log(`[GrpcWebReflectionClient] Trying path: ${path}`);
        const response = await this.transport.unary(
          path,
          request,
          (req) => encodeReflectionRequest(req),
          (data) => {
            console.log('[GrpcWebReflectionClient] Response data:', Array.from(data.slice(0, 50)).map(b => b.toString(16).padStart(2, '0')).join(' '));
            return decodeReflectionResponse(data);
          },
          { timeout: 10000 }
        );
        console.log('[GrpcWebReflectionClient] Response decoded:', response.message);
        return response.message;
      } catch (err) {
        console.warn(`[GrpcWebReflectionClient] Path ${path} failed:`, err);
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastError || new Error('All reflection paths failed');
  }

  /**
   * List all services available on the server
   */
  async listServices(): Promise<ListServicesResponse> {
    const request: ServerReflectionRequest = {
      listServices: '*',  // Must be "*" to list all services
    };

    const decoded = await this.callReflection(request);

    if (decoded.errorResponse) {
      throw new Error(`Reflection error: ${decoded.errorResponse.errorMessage} (code: ${decoded.errorResponse.errorCode})`);
    }

    if (!decoded.listServicesResponse) {
      throw new Error('No list_services_response in reflection response');
    }

    // For each service, get the file descriptor to extract methods
    const services: ServiceInfo[] = [];
    for (const svc of decoded.listServicesResponse.services) {
      try {
        const fdResponse = await this.fileContainingSymbol(svc.name);
        const fd = decodeFileDescriptorProto(fdResponse.fileDescriptorProto);

        // Find the service in the file descriptor
        const serviceDesc = fd.services.find((s) => {
          const fullName = fd.package ? `${fd.package}.${s.name}` : s.name;
          return fullName === svc.name || s.name === svc.name;
        });

        services.push({
          name: svc.name,
          methods: serviceDesc?.methods.map((m) => m.name) || [],
        });
      } catch (err) {
        // If we can't get methods, just add the service name
        console.warn(`[GrpcWebReflectionClient] Failed to get methods for ${svc.name}:`, err);
        services.push({
          name: svc.name,
          methods: [],
        });
      }
    }

    return { services };
  }

  /**
   * Get file descriptor for a symbol (service or message name)
   */
  async fileContainingSymbol(symbol: string): Promise<FileContainingSymbolResponse> {
    const request: ServerReflectionRequest = {
      fileContainingSymbol: symbol,
    };

    const decoded = await this.callReflection(request);

    if (decoded.errorResponse) {
      throw new Error(`Reflection error: ${decoded.errorResponse.errorMessage} (code: ${decoded.errorResponse.errorCode})`);
    }

    if (!decoded.fileDescriptorResponse || decoded.fileDescriptorResponse.fileDescriptorProto.length === 0) {
      throw new Error('No file_descriptor_response in reflection response');
    }

    return {
      fileDescriptorProto: decoded.fileDescriptorResponse.fileDescriptorProto[0],
    };
  }

  /**
   * List all services with full details (method input/output types and message fields)
   */
  async listServicesWithDetails(): Promise<ListServicesWithDetailsResponse> {
    const request: ServerReflectionRequest = {
      listServices: '*',
    };

    const decoded = await this.callReflection(request);

    if (decoded.errorResponse) {
      throw new Error(`Reflection error: ${decoded.errorResponse.errorMessage} (code: ${decoded.errorResponse.errorCode})`);
    }

    if (!decoded.listServicesResponse) {
      throw new Error('No list_services_response in reflection response');
    }

    const services: ServiceDescriptor[] = [];
    const messages = new Map<string, MessageDescriptor>();

    // Collect all unique message types needed
    const messageTypesToFetch = new Set<string>();

    for (const svc of decoded.listServicesResponse.services) {
      try {
        const fdResponse = await this.fileContainingSymbol(svc.name);
        const fd = decodeFileDescriptorProto(fdResponse.fileDescriptorProto);

        // Add messages from this file descriptor
        for (const msg of fd.messages) {
          const fullName = fd.package ? `.${fd.package}.${msg.name}` : `.${msg.name}`;
          messages.set(fullName, {
            name: msg.name,
            fullName,
            fields: msg.fields.map(f => ({
              name: f.name,
              number: f.number,
              type: PROTO_TYPE_NAMES[f.type] || `TYPE_UNKNOWN_${f.type}`,
              typeName: f.typeName,
              label: PROTO_LABEL_NAMES[f.label] || `LABEL_UNKNOWN_${f.label}`,
              jsonName: f.jsonName,
            })),
          });
        }

        // Find the service in the file descriptor
        const serviceDesc = fd.services.find((s) => {
          const fullName = fd.package ? `${fd.package}.${s.name}` : s.name;
          return fullName === svc.name || s.name === svc.name;
        });

        if (serviceDesc) {
          services.push({
            name: svc.name,
            methods: serviceDesc.methods.map(m => ({
              name: m.name,
              inputType: m.inputType,
              outputType: m.outputType,
              clientStreaming: m.clientStreaming,
              serverStreaming: m.serverStreaming,
            })),
          });

          // Collect message types to fetch
          for (const method of serviceDesc.methods) {
            if (method.inputType) messageTypesToFetch.add(method.inputType);
            if (method.outputType) messageTypesToFetch.add(method.outputType);
          }
        }
      } catch (err) {
        console.warn(`[GrpcWebReflectionClient] Failed to get details for ${svc.name}:`, err);
        services.push({
          name: svc.name,
          methods: [],
        });
      }
    }

    // Fetch any missing message types (e.g., from other files)
    for (const msgType of messageTypesToFetch) {
      if (!messages.has(msgType)) {
        try {
          // Remove leading dot for symbol lookup
          const symbol = msgType.startsWith('.') ? msgType.slice(1) : msgType;
          const fdResponse = await this.fileContainingSymbol(symbol);
          const fd = decodeFileDescriptorProto(fdResponse.fileDescriptorProto);

          for (const msg of fd.messages) {
            const fullName = fd.package ? `.${fd.package}.${msg.name}` : `.${msg.name}`;
            if (!messages.has(fullName)) {
              messages.set(fullName, {
                name: msg.name,
                fullName,
                fields: msg.fields.map(f => ({
                  name: f.name,
                  number: f.number,
                  type: PROTO_TYPE_NAMES[f.type] || `TYPE_UNKNOWN_${f.type}`,
                  typeName: f.typeName,
                  label: PROTO_LABEL_NAMES[f.label] || `LABEL_UNKNOWN_${f.label}`,
                  jsonName: f.jsonName,
                })),
              });
            }
          }
        } catch (err) {
          console.warn(`[GrpcWebReflectionClient] Failed to fetch message type ${msgType}:`, err);
        }
      }
    }

    return { services, messages };
  }
}
