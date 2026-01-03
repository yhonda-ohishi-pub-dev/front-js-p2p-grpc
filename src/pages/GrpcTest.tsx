import { useState } from 'react';
import { useP2PConnection } from '../hooks/useP2PConnection';
import { useReflection } from '../hooks/useReflection';
import { createScraperClient, type ScraperClient } from '../api/scraperClient';
import { createDynamicClient } from '../api/dynamicClient';
import { AppList } from '../components/AppList';
import { ConnectionStatus } from '../components/ConnectionStatus';
import type { MethodInfo } from '../stores/reflectionStore';

type MethodName = 'health' | 'scrape' | 'scrapeMultiple' | 'getDownloadedFiles' | 'streamDownload';

interface MethodConfig {
  name: string;
  description: string;
  hasParams: boolean;
  isStreaming?: boolean;
}

const METHODS: Record<MethodName, MethodConfig> = {
  health: {
    name: 'Health',
    description: 'サーバーのヘルスチェック',
    hasParams: false,
  },
  scrape: {
    name: 'Scrape',
    description: '単一アカウントのスクレイピング',
    hasParams: true,
  },
  scrapeMultiple: {
    name: 'ScrapeMultiple',
    description: '複数アカウントのスクレイピング',
    hasParams: true,
  },
  getDownloadedFiles: {
    name: 'GetDownloadedFiles',
    description: 'ダウンロード済みファイルの取得',
    hasParams: false,
  },
  streamDownload: {
    name: 'StreamDownload',
    description: 'ストリーミングダウンロード',
    hasParams: true,
    isStreaming: true,
  },
};

export function GrpcTest() {
  const {
    apps,
    connections,
    connectToApp,
    disconnectFromApp,
    getTransport,
    getStreamTransport,
  } = useP2PConnection();

  const {
    discoverServices,
    getServicesForApp,
    getFieldsForMessage,
  } = useReflection();

  const [selectedApp, setSelectedApp] = useState<string | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<MethodName>('health');
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [accountsJson, setAccountsJson] = useState('[\n  { "userId": "user1", "password": "pass1" },\n  { "userId": "user2", "password": "pass2" }\n]');
  const [sessionFolder, setSessionFolder] = useState('');
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [streamProgress, setStreamProgress] = useState<{
    fileIndex: number;
    totalFiles: number;
    filename: string;
    progress: number;
  } | null>(null);
  const [downloadedFiles, setDownloadedFiles] = useState<Map<string, Uint8Array>>(new Map());

  // Dynamic method execution state
  const [selectedDynamicMethod, setSelectedDynamicMethod] = useState<MethodInfo | null>(null);
  const [dynamicRequestJson, setDynamicRequestJson] = useState('{}');
  const [dynamicLoading, setDynamicLoading] = useState(false);
  const [dynamicResponse, setDynamicResponse] = useState<string | null>(null);
  const [dynamicError, setDynamicError] = useState<string | null>(null);
  const [dynamicLatency, setDynamicLatency] = useState<number | null>(null);

  // Get fields for currently selected method's input type
  const selectedMethodFields = selectedApp && selectedDynamicMethod?.inputType
    ? getFieldsForMessage(selectedApp, selectedDynamicMethod.inputType.replace(/^\./, ''))
    : undefined;

  // Generate default JSON from field info
  const generateDefaultJson = (fields: typeof selectedMethodFields): string => {
    if (!fields || fields.length === 0) return '{}';

    const obj: Record<string, unknown> = {};
    for (const field of fields) {
      // Convert snake_case to camelCase for JSON
      const jsonName = field.jsonName || field.name.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

      // Set default value based on type
      switch (field.type) {
        case 'TYPE_STRING':
          obj[jsonName] = field.defaultValue || '';
          break;
        case 'TYPE_INT32':
        case 'TYPE_INT64':
        case 'TYPE_UINT32':
        case 'TYPE_UINT64':
        case 'TYPE_SINT32':
        case 'TYPE_SINT64':
        case 'TYPE_FIXED32':
        case 'TYPE_FIXED64':
        case 'TYPE_SFIXED32':
        case 'TYPE_SFIXED64':
          obj[jsonName] = field.defaultValue ? parseInt(field.defaultValue) : 0;
          break;
        case 'TYPE_FLOAT':
        case 'TYPE_DOUBLE':
          obj[jsonName] = field.defaultValue ? parseFloat(field.defaultValue) : 0.0;
          break;
        case 'TYPE_BOOL':
          obj[jsonName] = field.defaultValue === 'true';
          break;
        case 'TYPE_BYTES':
          obj[jsonName] = '';
          break;
        case 'TYPE_MESSAGE':
          // Nested message - use empty object
          obj[jsonName] = field.label === 'LABEL_REPEATED' ? [] : {};
          break;
        case 'TYPE_ENUM':
          obj[jsonName] = 0;
          break;
        default:
          obj[jsonName] = null;
      }

      // Handle repeated fields
      if (field.label === 'LABEL_REPEATED' && field.type !== 'TYPE_MESSAGE') {
        obj[jsonName] = [];
      }
    }

    return JSON.stringify(obj, null, 2);
  };

  const handleConnect = async (appId: string) => {
    try {
      await connectToApp(appId);
      setSelectedApp(appId);

      // Auto-discover services after connection
      const transport = getTransport(appId);
      if (transport) {
        setIsDiscovering(true);
        try {
          const result = await discoverServices(appId, transport);
          console.log('[GrpcTest] Auto-discovered services:', result);
        } catch (err) {
          console.warn('[GrpcTest] Auto-discovery failed:', err);
        } finally {
          setIsDiscovering(false);
        }
      }
    } catch (err) {
      console.error('Failed to connect:', err);
    }
  };

  // Discover services using gRPC Reflection
  const handleDiscoverServices = async (appId: string) => {
    const transport = getTransport(appId);
    if (!transport) {
      setError('Transport not available');
      return;
    }

    setIsDiscovering(true);
    setError(null);

    try {
      const result = await discoverServices(appId, transport);
      console.log('[GrpcTest] Discovered services:', result);
    } catch (err) {
      console.error('[GrpcTest] Discovery failed:', err);
      setError(err instanceof Error ? err.message : 'Discovery failed');
    } finally {
      setIsDiscovering(false);
    }
  };

  // Get discovered services for selected app
  const discoveredServices = selectedApp ? getServicesForApp(selectedApp) : [];
  const hasDiscoveredServices = discoveredServices.length > 0;

  const connectedApps = Array.from(connections.entries())
    .filter(([, conn]) => conn.status === 'connected')
    .map(([appId]) => appId);

  // Handle streaming download
  const handleStreamDownload = async (client: ScraperClient) => {
    const startTime = performance.now();
    setStreamProgress(null);
    setDownloadedFiles(new Map());

    const fileBuffers = new Map<string, Uint8Array[]>();

    try {
      console.log('[GrpcTest] Starting streamDownload, sessionFolder:', sessionFolder || '(empty)');
      const stream = client.streamDownload(sessionFolder || undefined);
      console.log('[GrpcTest] stream object:', stream);
      console.log('[GrpcTest] stream.messages:', stream.messages);
      console.log('[GrpcTest] Starting to iterate stream.messages...');

      let chunkCount = 0;
      for await (const chunk of stream.messages) {
        chunkCount++;
        console.log('[GrpcTest] Received chunk #' + chunkCount + ':', {
          filename: chunk.filename,
          dataLength: chunk.data.length,
          offset: chunk.offset,
          totalSize: chunk.totalSize,
          isLastChunk: chunk.isLastChunk,
          fileIndex: chunk.fileIndex,
          totalFiles: chunk.totalFiles,
        });
        const { filename, data, offset, totalSize, isLastChunk, fileIndex, totalFiles } = chunk;

        // Update progress
        setStreamProgress({
          fileIndex,
          totalFiles,
          filename,
          progress: totalSize > 0 ? Math.round((Number(offset) + data.length) / Number(totalSize) * 100) : 0,
        });

        // Accumulate data
        if (!fileBuffers.has(filename)) {
          fileBuffers.set(filename, []);
        }
        fileBuffers.get(filename)!.push(data);

        // When file is complete, combine chunks
        if (isLastChunk) {
          const chunks = fileBuffers.get(filename)!;
          const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
          const combined = new Uint8Array(totalLength);
          let offset = 0;
          for (const c of chunks) {
            combined.set(c, offset);
            offset += c.length;
          }
          setDownloadedFiles(prev => new Map(prev).set(filename, combined));
        }
      }

      console.log('[GrpcTest] Stream iteration complete, total chunks:', chunkCount);
      console.log('[GrpcTest] Files in fileBuffers:', Array.from(fileBuffers.keys()));

      const endTime = performance.now();
      setLatency(Math.round(endTime - startTime));

      // Create summary response using fileBuffers (since downloadedFiles state may not be updated yet)
      const completedFiles = Array.from(fileBuffers.keys());
      const summary = {
        filesDownloaded: completedFiles.length,
        files: completedFiles,
        totalChunks: chunkCount,
      };
      console.log('[GrpcTest] Summary:', summary);
      setResponse(JSON.stringify(summary, null, 2));
      setStreamProgress(null);
    } catch (err) {
      console.error('[GrpcTest] streaming error:', err);
      setError(err instanceof Error ? err.message : 'Streaming error');
      setStreamProgress(null);
    } finally {
      setLoading(false);
    }
  };

  const handleCall = async () => {
    console.log('[GrpcTest] handleCall started');
    console.log('[GrpcTest] selectedApp:', selectedApp);

    if (!selectedApp) {
      setError('No app selected');
      return;
    }

    const transport = getTransport(selectedApp);
    console.log('[GrpcTest] transport:', transport);

    if (!transport) {
      setError('Transport not available - connection may not be ready');
      return;
    }

    const client = createScraperClient(transport);
    console.log('[GrpcTest] client:', client);

    setLoading(true);
    setError(null);
    setResponse(null);
    setLatency(null);

    const startTime = performance.now();

    try {
      let result;
      console.log('[GrpcTest] calling method:', selectedMethod);

      switch (selectedMethod) {
        case 'health':
          result = await client.health();
          break;
        case 'scrape':
          if (!userId || !password) {
            throw new Error('userId と password を入力してください');
          }
          result = await client.scrape(userId, password);
          break;
        case 'scrapeMultiple':
          try {
            const accounts = JSON.parse(accountsJson);
            result = await client.scrapeMultiple(accounts);
          } catch {
            throw new Error('Accounts JSON が不正です');
          }
          break;
        case 'getDownloadedFiles':
          result = await client.getDownloadedFiles();
          break;
        case 'streamDownload': {
          // Use separate stream channel for streaming
          console.log('[GrpcTest] Getting stream transport for streaming');
          console.log('[GrpcTest] selectedApp:', selectedApp);
          const streamTransport = await getStreamTransport(selectedApp);
          console.log('[GrpcTest] streamTransport:', streamTransport);
          console.log('[GrpcTest] streamTransport type:', streamTransport?.constructor?.name);
          console.log('[GrpcTest] has serverStreaming:', typeof (streamTransport as any)?.serverStreaming);
          if (!streamTransport) {
            throw new Error('Stream transport not available');
          }
          const streamClient = createScraperClient(streamTransport);
          console.log('[GrpcTest] streamClient created, calling handleStreamDownload');
          await handleStreamDownload(streamClient);
          return; // streaming handles its own response
        }
      }

      const endTime = performance.now();
      setLatency(Math.round(endTime - startTime));
      console.log('[GrpcTest] result:', result);
      if (result) {
        setResponse(JSON.stringify(result.message, null, 2));
      }
    } catch (err) {
      console.error('[GrpcTest] error:', err);
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  const methodConfig = METHODS[selectedMethod];

  // Handle dynamic method call
  const handleDynamicCall = async () => {
    if (!selectedApp || !selectedDynamicMethod) {
      setDynamicError('アプリとメソッドを選択してください');
      return;
    }

    const transport = selectedDynamicMethod.isStreaming
      ? await getStreamTransport(selectedApp)
      : getTransport(selectedApp);

    if (!transport) {
      setDynamicError('Transport not available');
      return;
    }

    setDynamicLoading(true);
    setDynamicError(null);
    setDynamicResponse(null);
    setDynamicLatency(null);

    const startTime = performance.now();

    try {
      let requestData: Record<string, unknown>;
      try {
        requestData = JSON.parse(dynamicRequestJson);
      } catch {
        throw new Error('Invalid JSON format');
      }

      const client = createDynamicClient(transport);

      if (selectedDynamicMethod.isStreaming) {
        // Server streaming
        const stream = client.serverStreaming(
          selectedDynamicMethod.fullPath,
          requestData
        );

        const messages: Record<string, unknown>[] = [];
        for await (const msg of stream.messages) {
          messages.push(msg);
          // Update response progressively
          setDynamicResponse(JSON.stringify(messages, null, 2));
        }

        const endTime = performance.now();
        setDynamicLatency(Math.round(endTime - startTime));
        setDynamicResponse(JSON.stringify({
          totalMessages: messages.length,
          messages,
        }, null, 2));
      } else {
        // Unary
        const response = await client.unary(
          selectedDynamicMethod.fullPath,
          requestData
        );

        const endTime = performance.now();
        setDynamicLatency(Math.round(endTime - startTime));
        setDynamicResponse(JSON.stringify(response.message, null, 2));
      }
    } catch (err) {
      console.error('[GrpcTest] Dynamic call error:', err);
      setDynamicError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setDynamicLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">gRPC Test</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - Test Panel */}
        <div className="lg:col-span-2 space-y-6">
          {/* App Selection */}
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <h2 className="font-medium text-gray-900 mb-4">1. アプリに接続</h2>
            <AppList
              apps={apps}
              connections={connections}
              onConnect={handleConnect}
              onDisconnect={disconnectFromApp}
            />
          </div>

          {/* Service Discovery */}
          {connectedApps.length > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-medium text-gray-900">2. サービス検出</h2>
                {selectedApp && (
                  <button
                    onClick={() => handleDiscoverServices(selectedApp)}
                    disabled={isDiscovering}
                    className="px-3 py-1.5 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isDiscovering ? (
                      <span className="flex items-center gap-1">
                        <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        検出中...
                      </span>
                    ) : (
                      'Discover Services'
                    )}
                  </button>
                )}
              </div>

              <div className="space-y-4">
                {/* App Selector */}
                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    接続済みアプリ
                  </label>
                  <select
                    value={selectedApp || ''}
                    onChange={(e) => setSelectedApp(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  >
                    <option value="">選択してください...</option>
                    {connectedApps.map((appId) => (
                      <option key={appId} value={appId}>
                        {appId}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Discovered Services */}
                {hasDiscoveredServices && (
                  <div className="p-4 bg-purple-50 rounded-lg border border-purple-200">
                    <h3 className="font-medium text-sm text-purple-800 mb-3">
                      発見されたサービス ({discoveredServices.length})
                    </h3>
                    <div className="space-y-3">
                      {discoveredServices.map((service) => (
                        <div key={service.name}>
                          <div className="font-mono text-sm text-purple-700 mb-1">
                            {service.name}
                          </div>
                          <div className="ml-4 space-y-1">
                            {service.methods.map((method) => (
                              <button
                                key={method.fullPath}
                                onClick={() => {
                                  setSelectedDynamicMethod(method);
                                  // Generate default JSON from field info if available
                                  const inputType = method.inputType?.replace(/^\./, '');
                                  const fields = inputType && selectedApp
                                    ? getFieldsForMessage(selectedApp, inputType)
                                    : undefined;
                                  setDynamicRequestJson(generateDefaultJson(fields));
                                  setDynamicResponse(null);
                                  setDynamicError(null);
                                }}
                                className={`flex items-center gap-2 text-sm w-full text-left px-2 py-1 rounded transition-colors ${
                                  selectedDynamicMethod?.fullPath === method.fullPath
                                    ? 'bg-purple-200 text-purple-800'
                                    : 'text-gray-600 hover:bg-purple-100'
                                }`}
                              >
                                <span className="font-mono">{method.name}</span>
                                {method.isStreaming && (
                                  <span className="px-1.5 py-0.5 text-xs bg-blue-100 text-blue-700 rounded">
                                    streaming
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Dynamic Method Execution */}
                {selectedDynamicMethod && (
                  <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                    <h3 className="font-medium text-sm text-gray-700 mb-3">
                      メソッド実行: {selectedDynamicMethod.fullPath}
                    </h3>

                    {/* Input Type Info */}
                    {selectedDynamicMethod.inputType && (
                      <div className="mb-3 text-xs text-gray-500">
                        Input: <span className="font-mono">{selectedDynamicMethod.inputType}</span>
                        {selectedDynamicMethod.outputType && (
                          <> / Output: <span className="font-mono">{selectedDynamicMethod.outputType}</span></>
                        )}
                      </div>
                    )}

                    {/* Field Info */}
                    {selectedMethodFields && selectedMethodFields.length > 0 && (
                      <div className="mb-4 p-2 bg-blue-50 rounded border border-blue-200">
                        <div className="text-xs font-medium text-blue-700 mb-2">フィールド情報</div>
                        <div className="space-y-1">
                          {selectedMethodFields.map((field) => (
                            <div key={field.number} className="text-xs font-mono text-blue-600">
                              <span className="text-blue-400">{field.number}.</span>{' '}
                              <span>{field.jsonName || field.name}</span>
                              <span className="text-blue-400">: {field.type.replace('TYPE_', '').toLowerCase()}</span>
                              {field.label === 'LABEL_REPEATED' && <span className="text-blue-400">[]</span>}
                              {field.defaultValue && (
                                <span className="text-gray-400"> = {field.defaultValue}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Request JSON Input */}
                    <div className="mb-4">
                      <label className="block text-sm text-gray-600 mb-1">
                        Request (JSON)
                      </label>
                      <textarea
                        value={dynamicRequestJson}
                        onChange={(e) => setDynamicRequestJson(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm h-24"
                        placeholder="{}"
                      />
                    </div>

                    {/* Execute Button */}
                    <button
                      onClick={handleDynamicCall}
                      disabled={dynamicLoading}
                      className="w-full px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium"
                    >
                      {dynamicLoading ? (
                        <span className="flex items-center justify-center gap-2">
                          <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                          </svg>
                          実行中...
                        </span>
                      ) : (
                        '実行'
                      )}
                    </button>

                    {/* Dynamic Response */}
                    {dynamicResponse && (
                      <div className="mt-4 p-3 bg-green-50 border border-green-200 rounded-lg">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-sm font-medium text-green-700">成功</span>
                          {dynamicLatency !== null && (
                            <span className="text-xs text-green-600">{dynamicLatency}ms</span>
                          )}
                        </div>
                        <pre className="text-xs text-green-800 font-mono whitespace-pre-wrap overflow-auto max-h-64">
                          {dynamicResponse}
                        </pre>
                      </div>
                    )}

                    {/* Dynamic Error */}
                    {dynamicError && (
                      <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg">
                        <span className="text-sm font-medium text-red-700">エラー</span>
                        <pre className="text-xs text-red-800 font-mono mt-1">{dynamicError}</pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Method Selection */}
          {connectedApps.length > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h2 className="font-medium text-gray-900 mb-4">3. メソッド選択 (プリセット)</h2>

              <div className="space-y-4">
                {/* Method Selector */}
                <div>
                  <label className="block text-sm text-gray-600 mb-1">
                    gRPC メソッド
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(METHODS) as MethodName[]).map((method) => (
                      <button
                        key={method}
                        onClick={() => setSelectedMethod(method)}
                        className={`p-3 rounded-lg border text-left transition-colors ${
                          selectedMethod === method
                            ? 'border-blue-500 bg-blue-50 text-blue-700'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="font-medium text-sm">
                          {METHODS[method].name}
                        </div>
                        <div className="text-xs text-gray-500 mt-1">
                          {METHODS[method].description}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Method Parameters */}
                {methodConfig.hasParams && selectedMethod === 'scrape' && (
                  <div className="space-y-3 p-4 bg-gray-50 rounded-lg">
                    <h3 className="font-medium text-sm text-gray-700">パラメータ</h3>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        User ID
                      </label>
                      <input
                        type="text"
                        value={userId}
                        onChange={(e) => setUserId(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                        placeholder="ユーザーID"
                      />
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Password
                      </label>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                        placeholder="パスワード"
                      />
                    </div>
                  </div>
                )}

                {methodConfig.hasParams && selectedMethod === 'scrapeMultiple' && (
                  <div className="space-y-3 p-4 bg-gray-50 rounded-lg">
                    <h3 className="font-medium text-sm text-gray-700">パラメータ</h3>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Accounts (JSON)
                      </label>
                      <textarea
                        value={accountsJson}
                        onChange={(e) => setAccountsJson(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm h-32"
                        placeholder='[{ "userId": "...", "password": "..." }]'
                      />
                    </div>
                  </div>
                )}

                {methodConfig.hasParams && selectedMethod === 'streamDownload' && (
                  <div className="space-y-3 p-4 bg-gray-50 rounded-lg">
                    <h3 className="font-medium text-sm text-gray-700">パラメータ</h3>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Session Folder (オプション)
                      </label>
                      <input
                        type="text"
                        value={sessionFolder}
                        onChange={(e) => setSessionFolder(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                        placeholder="空の場合は最新のセッション"
                      />
                    </div>
                  </div>
                )}

                {/* Streaming Progress */}
                {streamProgress && (
                  <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-blue-700">
                        ダウンロード中: {streamProgress.filename}
                      </span>
                      <span className="text-sm text-blue-600">
                        {streamProgress.fileIndex + 1} / {streamProgress.totalFiles} ファイル
                      </span>
                    </div>
                    <div className="w-full bg-blue-200 rounded-full h-2">
                      <div
                        className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                        style={{ width: `${streamProgress.progress}%` }}
                      />
                    </div>
                    <div className="text-xs text-blue-600 mt-1 text-right">
                      {streamProgress.progress}%
                    </div>
                  </div>
                )}

                {/* Call Button */}
                <button
                  onClick={handleCall}
                  disabled={!selectedApp || loading}
                  className="w-full px-4 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium"
                >
                  {loading ? (
                    <span className="flex items-center justify-center gap-2">
                      <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                          fill="none"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        />
                      </svg>
                      呼び出し中...
                    </span>
                  ) : (
                    `${methodConfig.name} を呼び出す`
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Response Panel */}
          {(response || error) && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-medium text-gray-900">4. レスポンス</h2>
                {latency !== null && (
                  <span className="text-sm text-gray-500">
                    {latency}ms
                  </span>
                )}
              </div>

              {response && (
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 text-green-700 font-medium mb-2">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    成功
                  </div>
                  <pre className="text-sm text-green-800 font-mono whitespace-pre-wrap overflow-auto max-h-96">
                    {response}
                  </pre>
                </div>
              )}

              {error && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 text-red-700 font-medium mb-2">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                    エラー
                  </div>
                  <pre className="text-sm text-red-800 font-mono">{error}</pre>
                </div>
              )}
            </div>
          )}

          {/* Downloaded Files Panel */}
          {downloadedFiles.size > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h2 className="font-medium text-gray-900 mb-4">
                ダウンロード済みファイル ({downloadedFiles.size}件)
              </h2>
              <div className="space-y-2">
                {Array.from(downloadedFiles.entries()).map(([filename, data]) => (
                  <div
                    key={filename}
                    className="flex items-center justify-between p-3 bg-gray-50 rounded-lg"
                  >
                    <div className="flex items-center gap-3">
                      <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <div>
                        <div className="text-sm font-medium text-gray-900">{filename}</div>
                        <div className="text-xs text-gray-500">
                          {(data.length / 1024).toFixed(1)} KB
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        const buffer = new ArrayBuffer(data.length);
                        new Uint8Array(buffer).set(data);
                        const blob = new Blob([buffer]);
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = filename;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700"
                    >
                      保存
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column - Status */}
        <div className="space-y-6">
          <ConnectionStatus />
        </div>
      </div>
    </div>
  );
}
