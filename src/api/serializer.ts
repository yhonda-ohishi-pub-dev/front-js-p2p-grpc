// Protobuf serializer for DataChannel transport

import { toBinary, fromBinary } from '@bufbuild/protobuf';
import type { DescMessage, MessageShape } from '@bufbuild/protobuf';

/**
 * Create serialize/deserialize functions for a protobuf message schema
 */
export function createSerializer<T extends DescMessage>(schema: T) {
  return {
    serialize: (msg: MessageShape<T>): Uint8Array => toBinary(schema, msg),
    deserialize: (data: Uint8Array): MessageShape<T> => fromBinary(schema, data),
  };
}
