import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, ChevronRight, ChevronDown, RefreshCw, Search, Download, Trash2 } from 'lucide-react';
import { NavigationMenu } from './NavigationMenu';
import { useMenu } from '../context/MenuContext';
import {
  loadStandaloneFolderAudioWithPredictions,
  predictStandaloneSingleAudio,
  repredictStandaloneSingleAudio,
  StandaloneFolderAudioEntry,
  extractStandaloneNum
} from '../services/standalonePredictions';
import { 
  subscribeToStandalonePredictions, 
  getStandalonePredictionFolderKeys,
  createStandaloneFolderKey,
  deleteStandaloneFolderKey
} from '../firebase';

interface FolderData {
  id: string;
  name: string;
  timestamp?: string;
  date: string;
  time: string;
  fileCount?: number;
  totalSize?: string;
}

interface LocationState {
  standaloneId: string;
  standaloneName: string;
  folders: FolderData[];
}

export const DataHistoryStandaloneMaximizePage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isExpanded } = useMenu();
  const state = location.state as LocationState | undefined;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (!state?.folders) {
      navigate('/');
    }
  }, [state, navigate]);

  if (!state?.folders) return null;

  const { standaloneId, standaloneName, folders: initialFolders } = state;
  
  // Mutable folders state for re-sync
  const [folders, setFolders] = useState<FolderData[]>(initialFolders);
  const [resyncingFolders, setResyncingFolders] = useState(false);

  // Helper: format bytes
  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Re-sync: re-fetch all folders from Drive and sync with Firebase
  const handleReSync = async () => {
    if (resyncingFolders) return;
    setResyncingFolders(true);
    const standaloneNum = standaloneId.replace(/\D/g, '');
    if (!standaloneNum) {
      setResyncingFolders(false);
      return;
    }
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
      const response = await fetch(`${apiUrl}/api/standalone/folders/${standaloneNum}`);
      if (!response.ok) throw new Error('Failed to fetch from Drive');
      const data = await response.json();
      if (!data.success || !data.folders) throw new Error('Invalid response');

      // Get existing Firebase keys
      const existingKeys = await getStandalonePredictionFolderKeys(standaloneId);

      // Build new folders list (deduplicated by timestamp)
      const newFolders: FolderData[] = [];
      const driveTimestamps = new Set<string>();
      for (const folder of data.folders) {
        const ts = folder.timestamp;
        // Skip duplicates (same timestamp)
        if (driveTimestamps.has(ts)) continue;
        driveTimestamps.add(ts);
        const sizeBytes = folder.total_size || 0;
        const fileCount = folder.file_count || 0;
        const computedKey = `${ts}_${fileCount}_${sizeBytes}`;

        // If Drive returned 0 files, prefer any existing Firebase key for
        // this timestamp to avoid overwriting a real key with a phantom _0_0.
        const existingForTs = existingKeys.find(({ key }) => key.startsWith(`${ts}_`));
        let folderKey: string;
        if (existingForTs && fileCount === 0) {
          folderKey = existingForTs.key;
        } else {
          folderKey = computedKey;
          if (fileCount > 0 || !existingForTs) {
            try { await createStandaloneFolderKey(standaloneId, folderKey); } catch (e) { /* ignore */ }
          }
        }

        const dateRaw = ts.split('_')[0] || '';
        const timeRaw = ts.split('_')[1] || '';
        const dateStr = dateRaw.length === 8 ? `${dateRaw.slice(0,2)}/${dateRaw.slice(2,4)}/${dateRaw.slice(4)}` : folder.date || '';
        const timeStr = timeRaw.length === 4 ? `${timeRaw.slice(0,2)}:${timeRaw.slice(2)}` : folder.time || '';
        newFolders.push({
          id: folderKey,
          name: folder.name,
          date: dateStr,
          time: timeStr,
          fileCount: fileCount,
          totalSize: folder.total_size_formatted || formatBytes(sizeBytes)
        });
      }

      // Delete Firebase keys whose timestamp no longer exists in Drive.
      // Match by timestamp PREFIX so variants for the same session resolve
      // to one Drive folder entry.
      for (const { key } of existingKeys) {
        const keyTs = key.split('_').slice(0, 2).join('_');
        if (!driveTimestamps.has(keyTs)) {
          try { await deleteStandaloneFolderKey(standaloneId, key); } catch (e) { /* ignore */ }
        }
      }

      const idToMs = (id: string) => {
        const p = (id || '').split('_');
        if (p.length >= 2 && p[0].length === 8) {
          const d = p[0], t = p[1];
          return new Date(+d.slice(4), +d.slice(2,4)-1, +d.slice(0,2), +(t.slice(0,2)||'0'), +(t.slice(2,4)||'0')).getTime();
        }
        return 0;
      };
      setFolders(newFolders.sort((a, b) => idToMs(b.id || '') - idToMs(a.id || '')));
      console.log(`✅ [Maximize] Re-sync complete: ${newFolders.length} folders`);
    } catch (error) {
      console.error(`❌ [Maximize] Re-sync error:`, error);
    } finally {
      setResyncingFolders(false);
    }
  };

  // Debug: Log all folder IDs on mount
  useEffect(() => {
    console.log('🔍 DataHistoryStandaloneMaximizePage - All folders:', folders.map((f, idx) => ({ id: f.id, name: f.name, idx })));
  }, [folders]);

  // Subscribe to Firebase predictions for real-time sync across views
  useEffect(() => {
    console.log('🔔 [DataHistoryStandaloneMaximizePage] Setting up Firebase prediction listener...');
    const unsubscribe = subscribeToStandalonePredictions(standaloneId, (predictions: any) => {
      console.log('🔔 [DataHistoryStandaloneMaximizePage] Received Firebase prediction update');
      
      // Update any loaded folder's audio files with new predictions
      setFolderAudioFiles(prev => {
        const updated = { ...prev };
        Object.keys(updated).forEach(folderId => {
          // Find the folder to get its id (which is the folderKey)
          const folder = folders.find(f => f.id === folderId);
          if (!folder) return;
          
          // folder.id IS the folderKey. Try to match against predictions tree keys.
          // subscribeToStandalonePredictions returns prediction data keyed by folder key.
          // Try both full folderKey and timestamp-only for backward compatibility.
          const timestamp = folder.name.toLowerCase().split('_').slice(1).join('_');
          const folderPredictions = predictions[folder.id] || predictions[timestamp];
          if (!folderPredictions) return;
          
          updated[folderId] = updated[folderId].map(audio => {
            const batMatch = audio.file_name.match(/bat[_]?(\d+)/i);
            const batNum = batMatch ? batMatch[1] : audio.file_name.replace('.wav', '');
            const filePredictions = folderPredictions[batNum];
            
            if (filePredictions) {
              const predsArray = Object.keys(filePredictions)
                .filter(key => !isNaN(parseInt(key)))
                .sort((a, b) => parseInt(a) - parseInt(b))
                .map(key => ({
                  species: filePredictions[key].s,
                  confidence: filePredictions[key].c
                }));
              return {
                ...audio,
                species: predsArray,
                predicted_species: predsArray[0]?.species || 'Unknown',
                confidence: predsArray[0]?.confidence || 0,
                from_cache: true,
                needs_prediction: false
              };
            }
            return audio;
          });
        });
        return updated;
      });
    });

    return () => {
      console.log('🔕 [DataHistoryStandaloneMaximizePage] Cleaning up Firebase listener');
      unsubscribe();
    };
  }, [standaloneId, folders]);

  // Cancel ongoing predictions when component unmounts (navigating away)
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        console.log(`🚫 [DataHistoryStandaloneMaximizePage] Component unmounting - cancelling all predictions`);
        abortControllerRef.current.abort();
      }
    };
  }, []);
  
  // State for expandable folders
  const [expandedFolderId, setExpandedFolderId] = useState<string | null>(null);
  const [loadingFolderAudio, setLoadingFolderAudio] = useState<string | null>(null);
  const [folderAudioFiles, setFolderAudioFiles] = useState<{[key: string]: StandaloneFolderAudioEntry[]}>({});
  const [globalSearch, setGlobalSearch] = useState('');
  const [downloadingFolders, setDownloadingFolders] = useState<Set<string>>(new Set());
  const [deletingFolders, setDeletingFolders] = useState<Set<string>>(new Set());

  // Handle folder deletion from Drive and Firebase
  const handleDeleteFolder = async (folder: FolderData) => {
    if (deletingFolders.has(folder.name)) return;
    
    // Confirm deletion
    if (!window.confirm(`Are you sure you want to delete "${folder.name}"? This will remove it from both Google Drive and Firebase.`)) {
      return;
    }
    
    setDeletingFolders(prev => new Set(prev).add(folder.name));
    try {
      const apiBase = import.meta.env.VITE_API_URL || 'http://localhost:5000';
      const response = await fetch(`${apiBase}/api/folder/delete?folder_name=${encodeURIComponent(folder.name)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      const data = await response.json();
      
      if (data.success) {
        // Delete from Firebase
        try {
          await deleteStandaloneFolderKey(standaloneId, folder.id);
        } catch (e) {
          console.error('Failed to delete from Firebase:', e);
        }
        
        // Remove from local state
        setFolders(prev => prev.filter(f => f.id !== folder.id));
        
        // Clear audio files cache for this folder
        setFolderAudioFiles(prev => {
          const updated = { ...prev };
          delete updated[folder.id];
          return updated;
        });
        
        console.log(`✅ Deleted folder: ${folder.name}`);
      } else {
        console.error(`❌ Failed to delete folder: ${data.message}`);
        alert(`Failed to delete folder: ${data.message}`);
      }
    } catch (error) {
      console.error('❌ Error deleting folder:', error);
      alert('Failed to delete folder. Please try again.');
    } finally {
      setDeletingFolders(prev => {
        const next = new Set(prev);
        next.delete(folder.name);
        return next;
      });
    }
  };

  // AbortController for cancelling ongoing predictions when component unmounts
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleBack = () => navigate('/');

  // Parse "DD/MM/YY" or "DD/MM/YYYY" + "HH:MM" into a sortable timestamp
  const parseDateTimeToMs = (date: string, time: string): number => {
    const p = (date || '').split('/');
    if (p.length < 3) return 0;
    const dd = parseInt(p[0]) || 1;
    const mm = parseInt(p[1]) || 1;
    const yyRaw = parseInt(p[2]) || 0;
    const yyyy = yyRaw < 100 ? 2000 + yyRaw : yyRaw;
    const tp = (time || '').split(':');
    return new Date(yyyy, mm - 1, dd, parseInt(tp[0]) || 0, parseInt(tp[1]) || 0).getTime();
  };

  const filteredFolders = folders
    .filter(folder => {
      const q = globalSearch.toLowerCase();
      return (
        folder.name.toLowerCase().includes(q) ||
        (folder.date || '').toLowerCase().includes(q) ||
        (folder.time || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => parseDateTimeToMs(b.date, b.time) - parseDateTimeToMs(a.date, a.time));

  // Function to load audio files for a folder (shared service)
  const loadFolderAudioFiles = async (folderId: string, folderName: string, forceRepredict = false) => {
    // Check if already loaded in state
    if (!forceRepredict && folderAudioFiles[folderId] && folderAudioFiles[folderId].length > 0) {
      const isProcessing = folderAudioFiles[folderId].some(f => f.processing);
      const needsPrediction = folderAudioFiles[folderId].some(f => f.needs_prediction && !f.processing);
      
      if (isProcessing) {
        console.log(`⏸️ [DataHistoryStandaloneMaximizePage] Folder ${folderName} is being processed, skipping reload`);
        return;
      }
      
      if (!needsPrediction) {
        console.log(`✅ [DataHistoryStandaloneMaximizePage] All files predicted for ${folderName}, using cache`);
        return;
      }
    }

    try {
      console.log(`📂 [DataHistoryStandaloneMaximizePage] Loading folder: ${folderName}`);
      
      const { timestamp: _ts, folderKey, entries, standaloneNum } = await loadStandaloneFolderAudioWithPredictions({
        standaloneId,
        folderName
      });

      setFolderAudioFiles(prev => ({
        ...prev,
        [folderId]: entries
      }));

      const cachedCount = entries.filter(e => e.from_cache).length;
      const waitingCount = entries.filter(e => e.needs_prediction).length;
      console.log(`✅ [DataHistoryStandaloneMaximizePage] Loaded ${entries.length} files: ${cachedCount} cached, ${waitingCount} need prediction`);

      const filesToPredict = entries
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.needs_prediction);

      if (filesToPredict.length > 0) {
        console.log(`🔬 [DataHistoryStandaloneMaximizePage] Starting SEQUENTIAL predictions for ${filesToPredict.length} files`);

        // Create new AbortController for this prediction batch
        abortControllerRef.current = new AbortController();
        const signal = abortControllerRef.current.signal;

        // Process predictions ONE BY ONE (sequentially)
        (async () => {
          for (const { entry, index } of filesToPredict) {
            if (signal.aborted) {
              console.log(`🚫 [DataHistoryStandaloneMaximizePage] Predictions cancelled - stopping at ${entry.file_name}`);
              break;
            }
            
            try {
              console.log(`🔬 [DataHistoryStandaloneMaximizePage] Predicting ${index + 1}/${filesToPredict.length}: ${entry.file_name}`);
              
              setFolderAudioFiles(prev => {
                const updated = [...(prev[folderId] || [])];
                if (updated[index]) {
                  updated[index] = {
                    ...updated[index],
                    processing: true,
                    predicted_species: 'Processing...'
                  };
                }
                return { ...prev, [folderId]: updated };
              });

              const updatedEntry = await predictStandaloneSingleAudio({
                standaloneId,
                standaloneNum,
                folderKey,
                audio: entry,
                signal
              });

              setFolderAudioFiles(prev => {
                const updated = [...(prev[folderId] || [])];
                if (updated[index]) {
                  updated[index] = updatedEntry;
                }
                return { ...prev, [folderId]: updated };
              });
              
              console.log(`✅ [DataHistoryStandaloneMaximizePage] Completed ${index + 1}/${filesToPredict.length}: ${entry.file_name}`);
            } catch (err) {
              if (err instanceof Error && err.name === 'AbortError') {
                console.log(`🚫 [DataHistoryStandaloneMaximizePage] Prediction cancelled for ${entry.file_name}`);
                break;
              }
              
              console.error('[DataHistoryStandaloneMaximizePage] Prediction error:', err);
              
              setFolderAudioFiles(prev => {
                const updated = [...(prev[folderId] || [])];
                if (updated[index]) {
                  updated[index] = {
                    ...updated[index],
                    processing: false,
                    predicted_species: 'Error',
                    error: err instanceof Error ? err.message : 'Unknown error'
                  };
                }
                return { ...prev, [folderId]: updated };
              });
            }
          }
          console.log(`🎉 [DataHistoryStandaloneMaximizePage] All predictions completed for ${folderName}`);
        })();
      }
    } catch (error) {
      console.error(`❌ Error loading folder:`, error);
      setFolderAudioFiles(prev => ({
        ...prev,
        [folderId]: []
      }));
    }
  };

  // Toggle folder expansion
  const toggleFolderExpansion = async (folder: FolderData) => {
    console.log('🔍 Toggle clicked:', {
      clickedId: folder.id,
      clickedName: folder.name,
      currentExpandedId: expandedFolderId,
      willExpand: expandedFolderId !== folder.id
    });
    
    if (expandedFolderId === folder.id) {
      setExpandedFolderId(null);
      console.log('✅ Collapsed folder');
    } else {
      setExpandedFolderId(folder.id);
      console.log('✅ Expanded folder:', folder.id);
      
      if (!folderAudioFiles[folder.id] || folderAudioFiles[folder.id].length === 0) {
        setLoadingFolderAudio(folder.id);
        try {
          await loadFolderAudioFiles(folder.id, folder.name);
        } finally {
          setLoadingFolderAudio(null);
        }
      }
    }
  };

  // Re-predict single file
  const repredictSingleFile = async (folder: FolderData, audioIdx: number, audio: StandaloneFolderAudioEntry) => {
    // folder.id IS the folderKey (e.g. "15082026_1430_5_2411648")
    const folderKey = folder.id;
    const standaloneNum = extractStandaloneNum(standaloneId);

    setFolderAudioFiles(prev => {
      const updated = [...(prev[folder.id] || [])];
      if (updated[audioIdx]) {
        updated[audioIdx] = {
          ...updated[audioIdx],
          processing: true,
          predicted_species: 'Processing...'
        };
      }
      return { ...prev, [folder.id]: updated };
    });

    try {
      const updatedEntry = await repredictStandaloneSingleAudio({
        standaloneId,
        standaloneNum,
        folderKey,
        audio
      });

      setFolderAudioFiles(prev => {
        const updated = [...(prev[folder.id] || [])];
        if (updated[audioIdx]) {
          updated[audioIdx] = updatedEntry;
        }
        return { ...prev, [folder.id]: updated };
      });
    } catch (error) {
      console.error('Error re-predicting:', error);
      setFolderAudioFiles(prev => {
        const updated = [...(prev[folder.id] || [])];
        if (updated[audioIdx]) {
          updated[audioIdx] = {
            ...updated[audioIdx],
            predicted_species: 'Error',
            processing: false,
            error: error instanceof Error ? error.message : 'Unknown error'
          };
        }
        return { ...prev, [folder.id]: updated };
      });
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50/80 to-blue-50/30 relative">
      <NavigationMenu />

      <div className={`bg-gradient-to-r from-emerald-700 via-teal-600 to-emerald-700 shadow-lg transition-all duration-300 ${isExpanded ? 'ml-64' : 'ml-16'}`}>
        <div className="max-w-7xl mx-auto px-4 py-4 border-b border-emerald-600/20 h-16 flex items-center">
          <div className="flex items-center gap-4">
            <button onClick={handleBack} className="p-2 bg-white/20 rounded-lg hover:bg-white/30 transition-colors">
              <ArrowLeft className="w-6 h-6 text-white" />
            </button>
            <div>
              <h1 className="text-lg font-semibold text-white">Data History - Full View</h1>
              <p className="text-sm text-emerald-100">{standaloneName}</p>
            </div>
          </div>
        </div>
      </div>

      <div className={`max-w-7xl mx-auto px-4 py-8 transition-all duration-300 ${isExpanded ? 'ml-64' : 'ml-16'}`}>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 hover:shadow-lg hover:border-emerald-300 transition-all duration-300 overflow-hidden">
          
          {/* Search bar */}
          <div className="p-4 border-b border-gray-200">
            <div className="flex items-center gap-3">
              <div className="flex-1 relative">
                <input
                  type="text"
                  placeholder="Search folder name, date, time..."
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 pl-9"
                />
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 transform -translate-y-1/2" />
              </div>
              <button
                onClick={handleReSync}
                disabled={resyncingFolders}
                className="flex items-center gap-1 px-3 py-2 text-sm bg-blue-50 text-blue-700 rounded-md hover:bg-blue-100 border border-blue-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="Check Drive for new/removed folders"
              >
                <RefreshCw className={`w-4 h-4 ${resyncingFolders ? 'animate-spin' : ''}`} />
                Re-sync
              </button>
              <div className="text-sm text-gray-600 whitespace-nowrap">{filteredFolders.length} of {folders.length} folders</div>
            </div>
          </div>

          {/* Data History Table */}
          <div className="overflow-x-auto">
            {folders.length === 0 ? (
              <div className="text-center py-8 text-sm text-gray-500">
                No standalone recording folders found
              </div>
            ) : (
              <table className="w-full table-fixed divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="w-[3%] px-3 py-1.5"></th>
                    <th className="w-[22%] px-3 py-1.5 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Folder Name</th>
                    <th className="w-[15%] px-3 py-1.5 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
                    <th className="w-[15%] px-3 py-1.5 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Time</th>
                    <th className="w-[15%] px-3 py-1.5 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Files</th>
                    <th className="w-[15%] px-3 py-1.5 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Size</th>
                    <th className="w-[15%] px-3 py-1.5 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {filteredFolders.map((folder, index) => (
                    <React.Fragment key={folder.id || `folder-${index}`}>
                      {/* Folder Row */}
                      <tr className="hover:bg-emerald-50/40 transition-colors duration-200">
                        <td className="px-1 py-1.5 text-center">
                          <button
                            onClick={() => toggleFolderExpansion(folder)}
                            className="p-0.5 hover:bg-slate-200 rounded transition-colors"
                          >
                            {loadingFolderAudio === folder.id ? (
                              <Loader2 className="w-3 h-3 animate-spin text-emerald-600" />
                            ) : expandedFolderId === folder.id ? (
                              <ChevronDown className="w-3 h-3 text-slate-600" />
                            ) : (
                              <ChevronRight className="w-3 h-3 text-slate-600" />
                            )}
                          </button>
                        </td>
                        <td 
                          className="px-3 py-1.5 text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                          onClick={() => navigate(`/standalone/${standaloneId}/folder/${encodeURIComponent(folder.name)}`, {
                            state: { folderName: folder.name, folderId: folder.id }
                          })}
                        >
                          {folder.name}
                        </td>
                        <td className="px-3 py-1.5 text-xs text-gray-700">
                          {folder.date || '-'}
                        </td>
                        <td className="px-3 py-1.5 text-xs text-gray-700">
                          {folder.time || '-'}
                        </td>
                        <td className="px-3 py-1.5 text-xs text-gray-700">
                          {folder.fileCount || 0}
                        </td>
                        <td className="px-3 py-1.5 text-xs text-gray-700">
                          {folder.totalSize || '0 B'}
                        </td>
                        <td className="px-1 py-1.5 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => {
                                if (downloadingFolders.has(folder.name)) return;
                                setDownloadingFolders(prev => new Set(prev).add(folder.name));
                                const apiBase = import.meta.env.VITE_API_URL || 'http://localhost:5000';
                                const url = `${apiBase}/api/folder/download?folder_name=${encodeURIComponent(folder.name)}`;
                                const iframe = document.createElement('iframe');
                                iframe.style.display = 'none';
                                iframe.src = url;
                                document.body.appendChild(iframe);
                                setTimeout(() => document.body.removeChild(iframe), 120000);
                                setTimeout(() => setDownloadingFolders(prev => { const next = new Set(prev); next.delete(folder.name); return next; }), 5000);
                              }}
                              disabled={downloadingFolders.has(folder.name)}
                              className="p-1 rounded hover:bg-blue-100 text-blue-600 transition disabled:opacity-60"
                              title="Download folder as ZIP"
                            >
                              {downloadingFolders.has(folder.name)
                                ? <Loader2 className="w-4 h-4 animate-spin" />
                                : <Download className="w-4 h-4" />}
                            </button>
                            <button
                              onClick={() => handleDeleteFolder(folder)}
                              disabled={deletingFolders.has(folder.name)}
                              className="p-1 rounded hover:bg-red-100 text-red-600 transition disabled:opacity-60"
                              title="Delete folder"
                            >
                              {deletingFolders.has(folder.name)
                                ? <Loader2 className="w-4 h-4 animate-spin" />
                                : <Trash2 className="w-4 h-4" />}
                            </button>
                          </div>
                        </td>
                      </tr>
                      
                      {expandedFolderId === folder.id && (
                        <tr>
                          <td colSpan={7} className="p-0 bg-slate-50">
                            {loadingFolderAudio === folder.id ? (
                              <div className="text-center py-4 text-xs text-gray-500">
                                <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1" />
                                Loading bat calls...
                              </div>
                            ) : folderAudioFiles[folder.id]?.length > 0 ? (
                              <div className="p-2">
                                <table className="w-full text-xs border-collapse">
                                  <thead>
                                    <tr className="bg-emerald-100">
                                      <th className="border border-emerald-200 px-2 py-1 text-left font-semibold text-emerald-800">Audio File</th>
                                      <th className="border border-emerald-200 px-2 py-1 text-left font-semibold text-emerald-800">Top 5 Species</th>
                                      <th className="border border-emerald-200 px-2 py-1 text-center font-semibold text-emerald-800 w-16">Action</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {folderAudioFiles[folder.id].map((audio: StandaloneFolderAudioEntry, audioIdx: number) => (
                                      <tr key={audioIdx} className="hover:bg-emerald-50">
                                        <td className="border border-emerald-200 px-2 py-1 text-slate-700">
                                          {audio.file_name}
                                          {audio.from_cache && (
                                            <span className="ml-1 text-[9px] text-gray-500">(cached)</span>
                                          )}
                                        </td>
                                        <td className="border border-emerald-200 px-2 py-1">
                                          <div className="flex flex-wrap gap-1">
                                            {audio.processing ? (
                                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-yellow-100 text-yellow-800">
                                                <Loader2 className="w-3 h-3 animate-spin mr-1" />
                                                {audio.predicted_species || 'Processing...'}
                                              </span>
                                            ) : audio.species && audio.species.length > 0 ? (
                                              <>
                                                {audio.species.slice(0, 5).map((sp, spIdx) => (
                                                  <span 
                                                    key={spIdx}
                                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                                      spIdx === 0 ? 'bg-emerald-100 text-emerald-800' :
                                                      spIdx === 1 ? 'bg-blue-100 text-blue-800' :
                                                      spIdx === 2 ? 'bg-violet-100 text-violet-800' :
                                                      spIdx === 3 ? 'bg-orange-100 text-orange-800' :
                                                      'bg-pink-100 text-pink-800'
                                                    }`}
                                                  >
                                                    {sp.species} ({sp.confidence}%)
                                                  </span>
                                                ))}
                                                {audio.species.length > 5 && (
                                                  <span className="inline-flex items-center justify-center w-5 h-5 bg-gray-200 text-gray-700 rounded-full text-[10px] font-bold">
                                                    +{audio.species.length - 5}
                                                  </span>
                                                )}
                                              </>
                                            ) : audio.predicted_species === 'Error' ? (
                                              <span className="text-red-500 italic text-[10px]" title={audio.error}>
                                                Processing failed {audio.error && '(hover for error)'}
                                              </span>
                                            ) : audio.predicted_species === 'Processing' ? (
                                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-100 text-blue-800">
                                                <Loader2 className="w-3 h-3 animate-spin mr-1" />
                                                Processing...
                                              </span>
                                            ) : audio.predicted_species === 'Waiting' ? (
                                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-yellow-100 text-yellow-700">
                                                Waiting...
                                              </span>
                                            ) : (
                                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">
                                                Waiting...
                                              </span>
                                            )}
                                          </div>
                                        </td>
                                        <td className="border border-purple-200 px-1 py-1 text-center">
                                          {!audio.processing && (
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                repredictSingleFile(folder, audioIdx, audio);
                                              }}
                                              className="p-1 text-purple-600 hover:text-purple-800 rounded-full hover:bg-purple-50 transition-colors"
                                              title="Re-predict species"
                                            >
                                              <RefreshCw className="w-3 h-3" />
                                            </button>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              <div className="text-center py-3 text-xs text-gray-500">
                                No audio files found in this folder
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
