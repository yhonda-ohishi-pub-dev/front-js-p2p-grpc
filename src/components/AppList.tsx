import type { AppInfo } from '../p2p';
import type { ConnectionStatus } from '../stores/p2pStore';

interface AppListProps {
  apps: AppInfo[];
  connections: Map<string, { status: ConnectionStatus }>;
  onConnect: (appId: string) => void;
  onDisconnect: (appId: string) => void;
}

export function AppList({ apps, connections, onConnect, onDisconnect }: AppListProps) {
  if (apps.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        No apps available
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {apps.map((app) => {
        const connection = connections.get(app.appId);
        const isConnected = connection?.status === 'connected';
        const isConnecting = connection?.status === 'connecting';

        return (
          <div
            key={app.appId}
            className="bg-white rounded-lg border border-gray-200 p-4 hover:shadow-md transition-shadow"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span
                  className={`w-3 h-3 rounded-full ${
                    app.status === 'online' ? 'bg-green-500' : 'bg-gray-400'
                  }`}
                />
                <div>
                  <h3 className="font-medium text-gray-900">{app.name}</h3>
                  {app.appName && (
                    <p className="text-sm text-blue-600">{app.appName}</p>
                  )}
                  <p className="text-sm text-gray-500">{app.appId}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {app.capabilities && app.capabilities.length > 0 && (
                  <div className="flex gap-1">
                    {app.capabilities.map((cap) => (
                      <span
                        key={cap}
                        className="px-2 py-1 text-xs bg-gray-100 text-gray-600 rounded"
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                )}

                {isConnected ? (
                  <button
                    onClick={() => onDisconnect(app.appId)}
                    className="px-4 py-2 text-sm font-medium text-red-600 bg-red-50 rounded-lg hover:bg-red-100 transition-colors"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    onClick={() => onConnect(app.appId)}
                    disabled={app.status !== 'online' || isConnecting}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isConnecting ? 'Connecting...' : 'Connect'}
                  </button>
                )}
              </div>
            </div>

            {connection?.status === 'failed' && (
              <p className="mt-2 text-sm text-red-600">Connection failed</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
