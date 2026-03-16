import { useState, useEffect } from 'react';
import { Plus, Activity, Server, Users, TreePine, Map } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { ServerSection } from './components/ServerSection';
import { StandaloneCard } from './components/StandaloneCard';
import { AddServerModal } from './components/AddServerModal';
import { AddStandaloneModal } from './components/AddStandaloneModal';
import { ConfirmationModal } from './components/ConfirmationModal';
import { NetworkMapModal, MapPin as NetworkMapPin } from './components/NetworkMapModal';
import { useMenu } from './context/MenuContext';
import { useAuth } from './context/AuthContext';
import { createServer, deleteServer, loadAllServers, createStandalone, deleteStandalone, loadAllStandalones } from './firebase';

interface ServerData {
  id: string;
  name: string;
}

interface StandaloneData {
  id: string;
  name: string;
}

function App() {
  const { isExpanded } = useMenu();
  const { canAccessServer, canAccessStandalone, isAdmin } = useAuth();
  const location = useLocation();
  const [servers, setServers] = useState<ServerData[]>([]);
  const [standalones, setStandalones] = useState<StandaloneData[]>([]);
  const [totalClientsAssigned, setTotalClientsAssigned] = useState<number>(0);
  const [serverIsLive, setServerIsLive] = useState<boolean>(false);
  const [standaloneIsLive, setStandaloneIsLive] = useState<boolean>(false);
  const isLive = serverIsLive || standaloneIsLive;
  const [serverMapPins, setServerMapPins] = useState<NetworkMapPin[]>([]);
  const [standaloneMapPins, setStandaloneMapPins] = useState<NetworkMapPin[]>([]);
  const [isNetworkMapOpen, setIsNetworkMapOpen] = useState(false);
  const [isAddServerModalOpen, setIsAddServerModalOpen] = useState(false);
  const [isAddStandaloneModalOpen, setIsAddStandaloneModalOpen] = useState(false);

  // Welcome overlay — covers dashboard for 3s so it loads fully in the background
  const justLoggedIn = !!(location.state as any)?.justLoggedIn;
  const [showWelcome, setShowWelcome] = useState(justLoggedIn);
  const [welcomeOpacity, setWelcomeOpacity] = useState(1);
  useEffect(() => {
    if (justLoggedIn) window.history.replaceState({}, document.title);
  }, []);
  useEffect(() => {
    if (!showWelcome) return;
    // Hide scrollbar while overlay is visible — scrollbar-gutter:stable means NO layout shift
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const t1 = setTimeout(() => setWelcomeOpacity(0), 3500);  // fade starts at 3.5s
    const t2 = setTimeout(() => {
      setShowWelcome(false);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    }, 7500); // remove at 7.5s (after 3.5s fade)
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [showWelcome]);

  const [confirmationModal, setConfirmationModal] = useState<{
    isOpen: boolean;
    itemName: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    itemName: '',
    onConfirm: () => {}
  });

  // Load servers from Firebase and filter based on user permissions
  useEffect(() => {
    console.log('🔄 Setting up Firebase listener for servers...');
    const unsubscribe = loadAllServers((firebaseServers) => {
      console.log('📡 Firebase servers update received:', firebaseServers);
      const serverArray: ServerData[] = Object.keys(firebaseServers || {})
        .filter(serverKey => canAccessServer(serverKey)) // Filter based on permissions
        .map((serverKey) => ({
          id: serverKey,
          name: serverKey.replace(/^\w/, c => c.toUpperCase()).replace(/(\d+)/, ' $1')
        }));

      // Compute user-specific client count and detect server activity
      let clientCount = 0;
      let serverLive = false;
      Object.keys(firebaseServers || {}).forEach((serverKey) => {
        const serverNode = firebaseServers[serverKey] || {};
        const clients = serverNode.clients || {};
        // Only check servers the current user can access
        if (!canAccessServer(serverKey)) return;
        clientCount += Object.keys(clients).length;
        // 1. Server connection / mode
        if (serverNode.connection_status === true) serverLive = true;
        if (serverNode.mode && serverNode.mode.type && serverNode.mode.type !== 'idle') serverLive = true;
        if (serverNode.active_status?.status && serverNode.active_status.status !== 'idle') serverLive = true;
        // 2. Any client's scheduled_records has status === 'recording'
        //    (scheduled recording intentionally keeps mode.type='idle' so other clients stay enabled)
        Object.values(clients).forEach((client: any) => {
          const scheduledRecords = client?.scheduled_records || {};
          Object.values(scheduledRecords).forEach((rec: any) => {
            if (rec?.status === 'recording') serverLive = true;
          });
          // Also check client-level mode / active_status
          if (client?.mode?.type && client.mode.type !== 'idle') serverLive = true;
          if (client?.active_status?.status && client.active_status.status !== 'idle') serverLive = true;
        });
      });

      // Build map pins for servers the user can access
      const sPins: NetworkMapPin[] = [];
      Object.keys(firebaseServers || {}).forEach((serverKey) => {
        if (!canAccessServer(serverKey)) return;
        const info = firebaseServers[serverKey]?.server_info || {};
        const lat = Number(info.server_lat || 0);
        const lng = Number(info.server_long || 0);
        sPins.push({
          id: serverKey,
          name: serverKey.replace(/^\w/, c => c.toUpperCase()).replace(/(\d+)/, ' $1'),
          lat,
          lng,
          locationName: info.server_location_name || '',
          type: 'server',
          clientCount: Object.keys(firebaseServers[serverKey]?.clients || {}).length,
        });
      });
      setServerMapPins(sPins);

      setServers(serverArray);
      setTotalClientsAssigned(clientCount);
      setServerIsLive(serverLive);
    });

    return () => {
      console.log('🔴 Cleaning up Firebase listener for servers');
      unsubscribe();
    };
  }, [canAccessServer]);

  // Load standalones from Firebase and filter based on user permissions
  useEffect(() => {
    console.log('🔄 Setting up Firebase listener for standalones...');
    const unsubscribe = loadAllStandalones((firebaseStandalones) => {
      console.log('📡 Firebase standalones update received:', firebaseStandalones);
      const standaloneArray: StandaloneData[] = Object.keys(firebaseStandalones)
        .filter(standaloneKey => canAccessStandalone(standaloneKey)) // Filter based on permissions
        .map((standaloneKey) => ({
          id: standaloneKey,
          name: standaloneKey.replace(/^\w/, c => c.toUpperCase()).replace(/(\d+)/, ' $1')
        }));
      console.log('Setting standalones from Firebase (filtered):', standaloneArray);
      // Build map pins for standalones the user can access
      const slPins: NetworkMapPin[] = [];
      Object.keys(firebaseStandalones || {}).forEach((sid) => {
        if (!canAccessStandalone(sid)) return;
        const info = firebaseStandalones[sid]?.standaloneinfo || {};
        const lat = Number(info.lat || 0);
        const lng = Number(info.long || 0);
        slPins.push({
          id: sid,
          name: sid.replace(/^\w/, c => c.toUpperCase()).replace(/(\d+)/, ' $1'),
          lat,
          lng,
          locationName: info.location_name || '',
          type: 'standalone',
        });
      });
      setStandaloneMapPins(slPins);

      setStandalones(standaloneArray);
      // detect standalone activity — only for standalones the user can access
      let standaloneLive = false;
      Object.keys(firebaseStandalones || {}).forEach((sid) => {
        if (!canAccessStandalone(sid)) return;
        const node = firebaseStandalones[sid] || {};
        if (node.connection_status === true) standaloneLive = true;
        if (node.mode?.type && node.mode.type !== 'idle') standaloneLive = true;
        if (node.active_status?.status && node.active_status.status !== 'idle') standaloneLive = true;
        // Check standalone scheduled_records for active recording
        const scheduledRecords = node.scheduled_records || {};
        Object.values(scheduledRecords).forEach((rec: any) => {
          if (rec?.status === 'recording') standaloneLive = true;
        });
      });
      setStandaloneIsLive(standaloneLive);
    });

    return () => {
      console.log('🔴 Cleaning up Firebase listener for standalones');
      unsubscribe();
    };
  }, [canAccessStandalone]);

  const addServer = async (serverNumber: number, location?: { lat: number; long: number; name: string }) => {
    const serverId = `server${serverNumber}`;
    
    try {
      // Create server
      await createServer(serverId);
      
      // If location is provided, set it
      if (location) {
        const { getDatabase, ref, update } = await import('firebase/database');
        const db = getDatabase();
        const serverInfoRef = ref(db, `servers/${serverId}/server_info`);
        
        await update(serverInfoRef, {
          server_lat: location.lat,
          server_long: location.long,
          server_location_name: location.name
        });
      }
      
      console.log('Server created successfully in Firebase:', serverId);
    } catch (error) {
      console.error('Error creating server in Firebase:', error);
    }
  };

  const removeServer = (serverId: string) => {
    const serverToRemove = servers.find(server => server.id === serverId);
    if (!serverToRemove) return;
    
    setConfirmationModal({
      isOpen: true,
      itemName: serverToRemove.name,
      onConfirm: () => {
        deleteServer(serverId)
          .then(() => {
            console.log('Server deleted successfully');
          })
          .catch(error => console.error('Error deleting server:', error));
      }
    });
  };

  const addStandalone = async (standaloneNumber: number, location?: { lat: number; long: number; name: string }) => {
    const standaloneId = `standalone${standaloneNumber}`;
    
    try {
      await createStandalone(standaloneId, location);
      console.log('Standalone created successfully in Firebase:', standaloneId);
    } catch (error) {
      console.error('Error creating standalone in Firebase:', error);
    }
  };

  const removeStandalone = (standaloneId: string) => {
    const standaloneToRemove = standalones.find(standalone => standalone.id === standaloneId);
    if (!standaloneToRemove) return;
    
    setConfirmationModal({
      isOpen: true,
      itemName: standaloneToRemove.name,
      onConfirm: () => {
        deleteStandalone(standaloneId)
          .then(() => {
            console.log('Standalone deleted successfully');
          })
          .catch(error => console.error('Error deleting standalone:', error));
      }
    });
  };

  const totalServers = servers.length;
  const totalStandalones = standalones.length;
  const totalItems = totalServers + totalStandalones;

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50/80 to-blue-50/30 relative">
      {/* Welcome overlay — login.svg cover, hides dashboard until it fades out */}
      {showWelcome && (
        <>
          <style>{`
            @keyframes welcomeSlideIn {
              0%   { opacity: 0; transform: translateX(-60px); filter: blur(4px); }
              60%  { opacity: 1; transform: translateX(4px); filter: blur(0); }
              80%  { transform: translateX(-2px); }
              100% { opacity: 1; transform: translateX(0); }
            }
            .welcome-slide-in {
              animation: welcomeSlideIn 1.6s cubic-bezier(0.22, 1, 0.36, 1) 0.2s both;
            }
          `}</style>
          <div style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            width: '100vw',
            height: '100dvh',
            backgroundColor: '#0d1117',
            backgroundImage: 'url(/login.svg)',
            backgroundSize: 'cover', backgroundPosition: 'center',
            opacity: welcomeOpacity,
            transition: 'opacity 3.5s ease',
            pointerEvents: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.40)' }} />
            <p className="welcome-slide-in" style={{
              position: 'relative', zIndex: 1,
              color: 'rgba(255,255,255,0.80)',
              fontSize: 'clamp(1rem, 2.2vw, 1.6rem)',
              letterSpacing: '0.45em',
              textTransform: 'uppercase',
              fontWeight: 300,
              whiteSpace: 'nowrap',
              margin: 0,
              fontFamily: "'Segoe UI', system-ui, sans-serif",
            }}>WELCOME</p>
          </div>
        </>
      )}
      {/* Header */}
      <div className={`relative bg-[#0D6979] shadow-lg overflow-hidden transition-all duration-300 ${isExpanded ? 'ml-64' : 'ml-16'}`}>
        {/* Background Video */}
        <video 
          autoPlay 
          loop 
          muted 
          playsInline
          className="absolute inset-0 w-full h-full object-cover opacity-100"
          style={{ objectPosition: 'center 75%' }}
        >
          <source src="/vid1.mp4" type="video/mp4" />
          Your browser does not support the video tag.
        </video>
        
        {/* Overlay */}
        <div className="absolute inset-0" style={{ backgroundColor: 'rgba(13,105,121,0.35)' }}></div>
        
        {/* Calligraphy animation styles */}
        <style>{`
          @keyframes calliWrite {
            0%   { opacity: 0.5; letter-spacing: 0.04em; text-shadow: 0 0 0px transparent; }
            40%  { opacity: 0.95; letter-spacing: 0.08em; text-shadow: 0 2px 18px rgba(255,210,100,0.55), 0 0 40px rgba(255,200,60,0.18); }
            70%  { opacity: 0.85; letter-spacing: 0.06em; text-shadow: 0 1px 10px rgba(255,210,100,0.3); }
            100% { opacity: 0.5; letter-spacing: 0.04em; text-shadow: 0 0 0px transparent; }
          }
          .calli-wildsynapse {
            font-family: 'Great Vibes', cursive;
            animation: calliWrite 4s cubic-bezier(0.45, 0, 0.55, 1) infinite;
          }
        `}</style>

        {/* Content */}
        <div className="relative z-10 max-w-7xl mx-auto px-4 py-4">
          {/* Title row: title on left, calligraphy on far right */}
          <div className="flex items-center justify-between mb-3">

            {/* Title lines */}
            <div>
              <h1 className="text-3xl font-bold text-white mb-1">Wildlife Monitoring System</h1>
              <p className="text-emerald-100 text-base">Bat Conservation India Trust</p>
            </div>

            {/* Calligraphy — pinned to right corner */}
            

          </div>

          {/* Stats Cards — 4 columns, very transparent */}
          <div className="grid grid-cols-4 gap-3 pb-3">

            {/* Card 1: Servers */}
            <div className="bg-transparent rounded-xl p-3.5 border border-white/[0.25]">
              <div className="flex items-center gap-3">
                <div className="bg-transparent p-2 rounded-lg shrink-0">
                  <Server className="w-4 h-4 text-cyan-200" />
                </div>
                <div>
                  <div className="text-white font-bold text-lg leading-tight">{servers.length}</div>
                  <div className="text-white/70 text-xs mt-0.5">Servers</div>
                </div>
              </div>
            </div>

            {/* Card 2: Clients */}
            <div className="bg-transparent rounded-xl p-3.5 border border-white/[0.25]">
              <div className="flex items-center gap-3">
                <div className="bg-transparent p-2 rounded-lg shrink-0">
                  <Users className="w-4 h-4 text-purple-200" />
                </div>
                <div>
                  <div className="text-white font-bold text-lg leading-tight">{totalClientsAssigned}</div>
                  <div className="text-white/70 text-xs mt-0.5">Clients</div>
                </div>
              </div>
            </div>

            {/* Card 3: Standalones */}
            <div className="bg-transparent rounded-xl p-3.5 border border-white/[0.25]">
              <div className="flex items-center gap-3">
                <div className="bg-transparent p-2 rounded-lg shrink-0">
                  <TreePine className="w-4 h-4 text-blue-200" />
                </div>
                <div>
                  <div className="text-white font-bold text-lg leading-tight">{totalStandalones}</div>
                  <div className="text-white/70 text-xs mt-0.5">Standalones</div>
                </div>
              </div>
            </div>

            {/* Card 4: Live Status */}
            <div className="bg-transparent rounded-xl p-3.5 border border-white/[0.25]">
              <div className="flex items-center gap-3">
                <div className="bg-transparent p-2 rounded-lg shrink-0">
                  <Activity className={`w-4 h-4 ${isLive ? 'text-green-300' : 'text-white/60'}`} />
                </div>
                <div>
                  <div className={`font-bold text-lg leading-tight flex items-center gap-1.5 ${isLive ? 'text-green-300' : 'text-white'}`}>
                    {isLive && <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />}
                    {isLive ? 'Live' : 'Offline'}
                  </div>
                  <div className="text-white/70 text-xs mt-0.5">System Status</div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className={`max-w-7xl mx-auto px-4 py-6 transition-all duration-300 ${isExpanded ? 'ml-64' : 'ml-16'}`}>
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Recording Stations Network</h2>
            <p className="text-gray-600 text-sm">Manage Servers, Standalones &amp; Clients</p>
          </div>

          <div className="flex items-center gap-3">
            {/* View Network Map — visible to all users */}
            <button
              onClick={() => setIsNetworkMapOpen(true)}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-all shadow-lg hover:shadow-xl text-sm"
            >
              <Map className="w-4 h-4" />
              View Network Map
            </button>

            {isAdmin() && (
              <>
                <button
                  onClick={() => setIsAddServerModalOpen(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-slate-700 text-white rounded-lg hover:bg-slate-800 transition-all shadow-lg hover:shadow-xl text-sm"
                >
                  <Plus className="w-5 h-5" />
                  Add Server
                </button>
                <button
                  onClick={() => setIsAddStandaloneModalOpen(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-[#0D6979] text-white rounded-lg hover:bg-[#0a5460] transition-all shadow-lg hover:shadow-xl text-sm"
                >
                  <Plus className="w-5 h-5" />
                  Add Standalone
                </button>
              </>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {/* Combine servers and standalones, then sort by number */}
          {[
            ...servers.map(s => ({ ...s, type: 'server' as const })),
            ...standalones.map(s => ({ ...s, type: 'standalone' as const }))
          ]
            .sort((a, b) => {
              const aNum = parseInt(a.name.match(/\d+/)?.[0] || '0');
              const bNum = parseInt(b.name.match(/\d+/)?.[0] || '0');
              return aNum - bNum;
            })
            .map((item) => (
              item.type === 'server' ? (
                <ServerSection
                  key={item.id}
                  serverId={item.id}
                  serverName={item.name}
                  onRemove={() => removeServer(item.id)}
                />
              ) : (
                <StandaloneCard
                  key={item.id}
                  standaloneId={item.id}
                  standaloneName={item.name}
                  onRemove={() => removeStandalone(item.id)}
                />
              )
            ))}
        </div>

        {servers.length === 0 && standalones.length === 0 && (
          <div className="text-center py-16">
            <div className="bg-gray-100 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-4">
              <Server className="w-10 h-10 text-gray-400" />
            </div>
            <h3 className="text-base font-medium text-gray-900 mb-2">No Recording Stations Available</h3>
            <p className="text-gray-500 mb-6 text-sm">
              {isAdmin() 
                ? 'Add your first server or standalone to get started' 
                : 'You have no assigned servers or standalones. Contact your administrator for access.'}
            </p>
            {isAdmin() && (
              <div className="flex items-center gap-3 justify-center">
                <button
                  onClick={() => setIsAddServerModalOpen(true)}
                  className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors text-sm"
                >
                  Add Server
                </button>
                <button
                  onClick={() => setIsAddStandaloneModalOpen(true)}
                  className="px-4 py-2 bg-[#0D6979] text-white rounded-lg hover:bg-[#0a5460] transition-colors text-sm"
                >
                  Add Standalone
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <AddServerModal
        isOpen={isAddServerModalOpen}
        onClose={() => setIsAddServerModalOpen(false)}
        onAdd={addServer}
        existingServers={servers.map(s => s.name)}
      />

      <AddStandaloneModal
        isOpen={isAddStandaloneModalOpen}
        onClose={() => setIsAddStandaloneModalOpen(false)}
        onAdd={addStandalone}
        existingStandalones={standalones.map(s => s.name)}
      />

      <ConfirmationModal
        isOpen={confirmationModal.isOpen}
        onClose={() => setConfirmationModal(prev => ({ ...prev, isOpen: false }))}
        onConfirm={confirmationModal.onConfirm}
        title="Delete Item?"
        message="Are you sure you want to delete this item?"
        itemName={confirmationModal.itemName}
        type="server"
      />

      <NetworkMapModal
        isOpen={isNetworkMapOpen}
        onClose={() => setIsNetworkMapOpen(false)}
        pins={[...serverMapPins, ...standaloneMapPins]}
      />
    </div>
  );
}

export default App;
