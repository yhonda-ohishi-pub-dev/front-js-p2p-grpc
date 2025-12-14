// Type-safe gRPC client for ETCScraper service over DataChannel

import { create } from '@bufbuild/protobuf';
import { DataChannelTransport, UnaryResponse } from '../p2p/DataChannelTransport';
import { createSerializer } from './serializer';
import {
  ScrapeRequestSchema,
  ScrapeResponseSchema,
  ScrapeMultipleRequestSchema,
  ScrapeMultipleResponseSchema,
  HealthRequestSchema,
  HealthResponseSchema,
  GetDownloadedFilesRequestSchema,
  GetDownloadedFilesResponseSchema,
  type ScrapeRequest,
  type ScrapeResponse,
  type ScrapeMultipleRequest,
  type ScrapeMultipleResponse,
  type HealthResponse,
  type GetDownloadedFilesResponse,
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

export interface ScraperClient {
  scrape(userId: string, password: string): Promise<UnaryResponse<ScrapeResponse>>;
  scrapeMultiple(accounts: Array<{ userId: string; password: string }>): Promise<UnaryResponse<ScrapeMultipleResponse>>;
  health(): Promise<UnaryResponse<HealthResponse>>;
  getDownloadedFiles(): Promise<UnaryResponse<GetDownloadedFilesResponse>>;
}

/**
 * Create a type-safe gRPC client for ETCScraper service
 */
export function createScraperClient(transport: DataChannelTransport): ScraperClient {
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
        healthDeserializer.deserialize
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
  Account,
};
