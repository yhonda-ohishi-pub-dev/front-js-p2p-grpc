// Type-safe gRPC client for ETCScraper service over DataChannel

import { create } from '@bufbuild/protobuf';
import { createSerializer } from './serializer';
import type { Transport } from '../hooks/useP2PConnection';

// Re-export types from cf-wbrtc-auth's transport
export type UnaryResponse<T> = {
  message: T;
  headers: Record<string, string>;
  trailers: Record<string, string>;
};

export type StreamingResponse<T> = {
  headers: Record<string, string>;
  trailers: Record<string, string>;
  messages: AsyncIterable<T>;
};
import {
  ScrapeRequestSchema,
  ScrapeResponseSchema,
  ScrapeMultipleRequestSchema,
  ScrapeMultipleResponseSchema,
  HealthRequestSchema,
  HealthResponseSchema,
  GetDownloadedFilesRequestSchema,
  GetDownloadedFilesResponseSchema,
  StreamDownloadRequestSchema,
  StreamDownloadChunkSchema,
  type ScrapeRequest,
  type ScrapeResponse,
  type ScrapeMultipleRequest,
  type ScrapeMultipleResponse,
  type HealthResponse,
  type GetDownloadedFilesResponse,
  type StreamDownloadRequest,
  type StreamDownloadChunk,
  type Account,
} from './generated/scraper_pb';

const scrapeSerializer = createSerializer(ScrapeRequestSchema);
const scrapeDeserializer = createSerializer(ScrapeResponseSchema);
const scrapeMultipleSerializer = createSerializer(ScrapeMultipleRequestSchema);
const scrapeMultipleDeserializer = createSerializer(ScrapeMultipleResponseSchema);
const healthSerializer = createSerializer(HealthRequestSchema);
const healthDeserializer = createSerializer(HealthResponseSchema);
const getDownloadedFilesSerializer = createSerializer(GetDownloadedFilesRequestSchema);
const getDownloadedFilesDeserializer = createSerializer(GetDownloadedFilesResponseSchema);
const streamDownloadSerializer = createSerializer(StreamDownloadRequestSchema);
const streamDownloadDeserializer = createSerializer(StreamDownloadChunkSchema);

export interface ScraperClient {
  scrape(userId: string, password: string): Promise<UnaryResponse<ScrapeResponse>>;
  scrapeMultiple(accounts: Array<{ userId: string; password: string }>): Promise<UnaryResponse<ScrapeMultipleResponse>>;
  health(): Promise<UnaryResponse<HealthResponse>>;
  getDownloadedFiles(): Promise<UnaryResponse<GetDownloadedFilesResponse>>;
  streamDownload(sessionFolder?: string): StreamingResponse<StreamDownloadChunk>;
}

/**
 * Create a type-safe gRPC client for ETCScraper service
 */
export function createScraperClient(transport: Transport): ScraperClient {
  return {
    async scrape(userId: string, password: string) {
      const request = create(ScrapeRequestSchema, { userId, password });
      return transport.unary<ScrapeRequest, ScrapeResponse>(
        '/scraper.ETCScraper/Scrape',
        request,
        scrapeSerializer.serialize,
        scrapeDeserializer.deserialize
      );
    },

    async scrapeMultiple(accounts: Array<{ userId: string; password: string }>) {
      const request = create(ScrapeMultipleRequestSchema, {
        accounts: accounts as Account[],
      });
      return transport.unary<ScrapeMultipleRequest, ScrapeMultipleResponse>(
        '/scraper.ETCScraper/ScrapeMultiple',
        request,
        scrapeMultipleSerializer.serialize,
        scrapeMultipleDeserializer.deserialize
      );
    },

    async health() {
      const request = create(HealthRequestSchema, {});
      return transport.unary(
        '/scraper.ETCScraper/Health',
        request,
        healthSerializer.serialize,
        (data: Uint8Array) => {
          console.log('[ScraperClient] Health response raw data:', data);
          console.log('[ScraperClient] Health response hex:', Array.from(data).map(b => b.toString(16).padStart(2, '0')).join(' '));
          console.log('[ScraperClient] Health response length:', data.length);
          try {
            const result = healthDeserializer.deserialize(data);
            console.log('[ScraperClient] Health response parsed:', result);
            return result;
          } catch (err) {
            console.error('[ScraperClient] Health deserialize error:', err);
            throw err;
          }
        }
      );
    },

    async getDownloadedFiles() {
      const request = create(GetDownloadedFilesRequestSchema, {});
      return transport.unary(
        '/scraper.ETCScraper/GetDownloadedFiles',
        request,
        getDownloadedFilesSerializer.serialize,
        getDownloadedFilesDeserializer.deserialize
      );
    },

    streamDownload(sessionFolder: string = '') {
      console.log('[ScraperClient] streamDownload called, sessionFolder:', sessionFolder);
      const request = create(StreamDownloadRequestSchema, { sessionFolder });
      console.log('[ScraperClient] streamDownload request:', request);
      const serialized = streamDownloadSerializer.serialize(request);
      console.log('[ScraperClient] streamDownload serialized request:', serialized);
      console.log('[ScraperClient] streamDownload serialized hex:', Array.from(serialized).map(b => b.toString(16).padStart(2, '0')).join(' '));

      const result = transport.serverStreaming<StreamDownloadRequest, StreamDownloadChunk>(
        '/scraper.ETCScraper/StreamDownload',
        request,
        streamDownloadSerializer.serialize,
        (data: Uint8Array) => {
          console.log('[ScraperClient] streamDownload deserializing chunk, length:', data.length);
          console.log('[ScraperClient] streamDownload chunk hex:', Array.from(data.slice(0, 100)).map(b => b.toString(16).padStart(2, '0')).join(' '));
          try {
            const chunk = streamDownloadDeserializer.deserialize(data);
            console.log('[ScraperClient] streamDownload deserialized chunk:', chunk);
            return chunk;
          } catch (err) {
            console.error('[ScraperClient] streamDownload deserialize error:', err);
            throw err;
          }
        },
        { timeout: 600000 } // 10 minutes timeout for large downloads
      );
      console.log('[ScraperClient] streamDownload result:', result);
      return result;
    },
  };
}

// Re-export types for convenience
export type {
  ScrapeRequest,
  ScrapeResponse,
  ScrapeMultipleRequest,
  ScrapeMultipleResponse,
  HealthResponse,
  GetDownloadedFilesResponse,
  StreamDownloadRequest,
  StreamDownloadChunk,
  Account,
};
