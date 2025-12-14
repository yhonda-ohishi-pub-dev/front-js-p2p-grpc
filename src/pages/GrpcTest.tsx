import { useState } from 'react';
import { useP2PConnection } from '../hooks/useP2PConnection';
import { createScraperClient, type ScraperClient } from '../api/scraperClient';
import { AppList } from '../components/AppList';
import { ConnectionStatus } from '../components/ConnectionStatus';

type MethodName = 'health' | 'scrape' | 'scrapeMultiple' | 'getDownloadedFiles';

interface MethodConfig {
  name: string;
  description: string;
  hasParams: boolean;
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
};

export function GrpcTest() {
  const {
    apps,
    connections,
    connectToApp,
    disconnectFromApp,
    getTransport,
  } = useP2PConnection();

  const [selectedApp, setSelectedApp] = useState<string | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<MethodName>('health');
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [accountsJson, setAccountsJson] = useState('[\n  { "userId": "user1", "password": "pass1" },\n  { "userId": "user2", "password": "pass2" }\n]');
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latency, setLatency] = useState<number | null>(null);

  const handleConnect = async (appId: string) => {
    try {
      await connectToApp(appId);
      setSelectedApp(appId);
    } catch (err) {
      console.error('Failed to connect:', err);
    }
  };

  const connectedApps = Array.from(connections.entries())
    .filter(([, conn]) => conn.status === 'connected')
    .map(([appId]) => appId);

  const getClient = (): ScraperClient | null => {
    if (!selectedApp) return null;
    const transport = getTransport(selectedApp);
    if (!transport) return null;
    return createScraperClient(transport);
  };

  const handleCall = async () => {
    const client = getClient();
    if (!client) {
      setError('Client not available');
      return;
    }

    setLoading(true);
    setError(null);
    setResponse(null);
    setLatency(null);

    const startTime = performance.now();

    try {
      let result;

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
      }

      const endTime = performance.now();
      setLatency(Math.round(endTime - startTime));
      setResponse(JSON.stringify(result.message, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  const methodConfig = METHODS[selectedMethod];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">gRPC Reflection Test</h1>
        <span className="text-sm text-gray-500">ETCScraper Service</span>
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

          {/* Method Selection */}
          {connectedApps.length > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h2 className="font-medium text-gray-900 mb-4">2. メソッド選択</h2>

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
                <h2 className="font-medium text-gray-900">3. レスポンス</h2>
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
        </div>

        {/* Right Column - Status */}
        <div className="space-y-6">
          <ConnectionStatus />

          {/* Service Info */}
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <h2 className="font-medium text-gray-900 mb-3">Service Info</h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Package</span>
                <span className="font-mono">scraper</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Service</span>
                <span className="font-mono">ETCScraper</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Methods</span>
                <span>{Object.keys(METHODS).length}</span>
              </div>
            </div>
          </div>

          {/* Method Paths */}
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <h2 className="font-medium text-gray-900 mb-3">gRPC Paths</h2>
            <div className="space-y-2">
              {(Object.keys(METHODS) as MethodName[]).map((method) => (
                <div
                  key={method}
                  className="text-xs font-mono text-gray-600 bg-gray-50 px-2 py-1 rounded"
                >
                  /scraper.ETCScraper/{METHODS[method].name}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
