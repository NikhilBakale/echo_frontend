import React, { useState, useEffect, useRef } from 'react';
import { MapPin, PlayCircle, Calendar, CheckCircle, Trash2, MoreVertical, Edit, Link, ChevronDown, ChevronRight, ChevronLeft, Maximize2, Loader2, RefreshCw, AlertTriangle, X, Download } from 'lucide-react';
import { ref, update, onValue } from 'firebase/database';
import { useNavigate } from 'react-router-dom';

import {
  subscribeToStandaloneInfo,
  subscribeToStandaloneScheduledRecords,
  subscribeToStandaloneMode,
  subscribeToStandaloneConnectionStatus,
  subscribeToStandaloneActiveStatus,
  setStandaloneLocationCommand,
  setStandaloneConnectCommand,
  setStandaloneInstantCommand,
  setStandaloneScheduleCommand,
  setStandaloneUploadCommand,
  resetStandalone,
  database,
  subscribeToStandalonePredictions,
  getStandalonePredictionFolderKeys,
  createStandaloneFolderKey,
  deleteStandaloneFolderKey,
} from '../firebase';
import {
  loadStandaloneFolderAudioWithPredictions,
  predictStandaloneSingleAudio,
  repredictStandaloneSingleAudio,
  StandaloneFolderAudioEntry
} from '../services/standalonePredictions';

interface StandaloneCardProps {
  standaloneId: string;
  standaloneName: string;
  onRemove: () => void;
}

export const StandaloneCard: React.FC<StandaloneCardProps> = ({
  standaloneId,
  standaloneName,
  onRemove
}) => {
  const navigate = useNavigate();
  
  // Helper function to format bytes to KB or MB
  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const mb = bytes / 1024 / 1024;
    if (mb >= 1) {
      return `${mb.toFixed(1)} MB`;
    }
    const kb = bytes / 1024;
    return `${kb.toFixed(1)} KB`;
  };

  const isValid24HourTime = (value: string) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
  const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

  // UI State
  const [isExpanded, setIsExpanded] = useState(false);
  const [showInstantModal, setShowInstantModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showStandaloneMenu, setShowStandaloneMenu] = useState(false);
  const [showEditLocationModal, setShowEditLocationModal] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [conflictData, setConflictData] = useState<Array<{time: string, duration: number, blockedRange: string}>>([]);
  const [editLat, setEditLat] = useState('');
  const [editLong, setEditLong] = useState('');
  const [editLocationName, setEditLocationName] = useState('');
  const [instantDuration, setInstantDuration] = useState('1'); // minutes
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [scheduleEndDate, setScheduleEndDate] = useState('');
  const [scheduleEndTime, setScheduleEndTime] = useState('');
  const [recordEveryday, setRecordEveryday] = useState(false);
  const [everydayTag, setEverydayTag] = useState<{keys: string[]; durationSec: number} | null>(null);
  
  // Collapse states
  const [isScheduledCollapsed, setIsScheduledCollapsed] = useState(true);
  const [isHistoryCollapsed, setIsHistoryCollapsed] = useState(true);
  
  // Pagination states
  const [scheduledPage, setScheduledPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const SCHEDULED_PAGE_SIZE = 5;
  const HISTORY_PAGE_SIZE = 5;
  
  // Status card state
  const [statusCard, setStatusCard] = useState<{ show: boolean; message: string; type: 'loading' | 'success' | 'progress' }>({ 
    show: false, 
    message: '', 
    type: 'loading' 
  });

  // Firebase READ states
  const [standaloneInfo, setStandaloneInfo] = useState<any>({});
  const [scheduledRecords, setScheduledRecords] = useState<any>({});
  const [mode, setMode] = useState<any>({});
  const [connectionStatus, setConnectionStatus] = useState<boolean>(false);
  const [activeStatus, setActiveStatus] = useState<any>({ status: 'idle', progress: 0, total_files: 0, total_size_bytes: 0 });

  // Data History states
  const [batHistory, setBatHistory] = useState<any[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [resyncingFolders, setResyncingFolders] = useState(false);
  const [expandedFolderId, setExpandedFolderId] = useState<string | null>(null);
  const [folderAudioFiles, setFolderAudioFiles] = useState<{[key: string]: StandaloneFolderAudioEntry[]}>({});
  const [loadingFolderAudio, setLoadingFolderAudio] = useState<string | null>(null);
  const [downloadingFolders, setDownloadingFolders] = useState<Set<string>>(new Set());
  const [deletingFolders, setDeletingFolders] = useState<Set<string>>(new Set());

  // Handle folder deletion from Drive and Firebase
  const handleDeleteFolder = async (folder: any) => {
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
        setBatHistory(prev => prev.filter(f => f.id !== folder.id));
        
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

  // AbortController for cancelling ongoing predictions when component unmounts (COPIED FROM CLIENT CARD)
  const abortControllerRef = useRef<AbortController | null>(null);

  // Derived states
  const hasActiveScheduledRecording = Object.values(scheduledRecords).some(
    (record: any) => record.status === 'recording'
  );
  const hasActiveScheduledUploading = Object.values(scheduledRecords).some(
    (record: any) => record.status === 'uploading'
  );
  const effectiveActiveStatus =
    activeStatus.status === 'idle' && hasActiveScheduledUploading
      ? { ...activeStatus, status: 'uploading' }
      : activeStatus;
  const isBusy = mode.type !== 'idle' || hasActiveScheduledRecording;
  const isDisabled = isBusy;

  const getEverydaySummaryChips = (tag: {keys: string[]; durationSec: number} | null) => {
    if (!tag?.keys?.length) return null;

    const sortedKeys = [...tag.keys].sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
    const firstStart = new Date(sortedKeys[0]);
    const lastStart = new Date(sortedKeys[sortedKeys.length - 1]);
    if (Number.isNaN(firstStart.getTime()) || Number.isNaN(lastStart.getTime())) return null;

    const firstEnd = new Date(firstStart.getTime() + (tag.durationSec || 0) * 1000);
    return {
      dateRange: `${firstStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} - ${lastStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
      timeRange: `${firstStart.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })} - ${firstEnd.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}`,
    };
  };

  // Subscribe to standalone info
  useEffect(() => {
    const unsubscribe = subscribeToStandaloneInfo(standaloneId, (info) => {
      setStandaloneInfo(info);
    });
    return unsubscribe;
  }, [standaloneId]);

  // Subscribe to mode
  useEffect(() => {
    const unsubscribe = subscribeToStandaloneMode(standaloneId, (modeData) => {
      setMode(modeData);
    });
    return unsubscribe;
  }, [standaloneId]);

  // Subscribe to connection status
  useEffect(() => {
    const unsubscribe = subscribeToStandaloneConnectionStatus(standaloneId, (status) => {
      setConnectionStatus(status);
    });
    return unsubscribe;
  }, [standaloneId]);

  // Subscribe to active status
  useEffect(() => {
    const unsubscribe = subscribeToStandaloneActiveStatus(standaloneId, (status) => {
      setActiveStatus(status || { status: 'idle', progress: 0, total_files: 0, total_size_bytes: 0 });
    });
    return unsubscribe;
  }, [standaloneId]);

  useEffect(() => {
    if (!showScheduleModal) return;

    const now = new Date();
    const end = new Date(now.getTime() + 30 * 60000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const toDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

    setScheduleDate(toDate(now));
    setScheduleTime(toTime(now));
    setScheduleEndDate(toDate(end));
    setScheduleEndTime(toTime(end));
  }, [showScheduleModal]);

  // Subscribe to scheduled records
  useEffect(() => {
    const unsubscribe = subscribeToStandaloneScheduledRecords(standaloneId, (records) => {
      const newRecords = records || {};
      // Remove placeholder if it exists
      if (newRecords._placeholder) {
        delete newRecords._placeholder;
      }
      setScheduledRecords(newRecords);
    });
    return unsubscribe;
  }, [standaloneId]);

  // Subscribe to everyday_schedule_tag from Firebase (persists across refresh)
  useEffect(() => {
    const tagRef = ref(database, `standalones/${standaloneId}/everyday_schedule_tag`);
    const unsubscribe = onValue(tagRef, (snapshot) => {
      setEverydayTag(snapshot.val() ?? null);
    });
    return () => unsubscribe();
  }, [standaloneId]);

  // Monitor everyday scheduled records — confirm all keys reach "scheduled" status
  const everydaySuccessHandledRef = useRef<string>('');
  useEffect(() => {
    if (!everydayTag?.keys?.length) return;
    // Only act if this device initiated the everyday schedule
    let isInitiator = false;
    try { isInitiator = localStorage.getItem(`everydayScheduling:${standaloneId}`) === standaloneId; } catch {}
    if (!isInitiator) return;
    // Check all keys — must all be "scheduled"
    const allScheduled = everydayTag.keys.every(key => {
      const record = scheduledRecords[key];
      return record && record.status === 'scheduled';
    });
    if (!allScheduled) return;
    // Deduplicate handling
    const handledKey = everydayTag.keys.join(',');
    if (everydaySuccessHandledRef.current === handledKey) return;
    everydaySuccessHandledRef.current = handledKey;
    setStatusCard({ show: true, message: 'All sessions scheduled', type: 'success' });
    window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, { type: 'idle', duration_sec: 0, schedule_key: '', updated_at: now });
      } catch {}
      setStatusCard({ show: false, message: '', type: 'loading' });
      setEverydayTag(null);
      try { localStorage.removeItem(`everydayScheduling:${standaloneId}`); } catch {}
      update(ref(database, `standalones/${standaloneId}`), { everyday_schedule_tag: null }).catch(() => {});
      everydaySuccessHandledRef.current = '';
    }, 5000);
  }, [scheduledRecords, everydayTag, standaloneId]);

  // Cancel ongoing predictions when component unmounts (COPIED FROM CLIENT CARD)
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        console.log(`🚫 [${standaloneId}] Component unmounting - cancelling all predictions`);
        abortControllerRef.current.abort();
      }
    };
  }, [standaloneId]);

  // Monitor scheduled records for "recording" status -> store in localStorage
  const recordingHandledRef = useRef<string>('');
  useEffect(() => {
    // Find any scheduled record with status="recording"
    let recordingScheduleKey = '';
    let recordingRecord: any = null;
    
    Object.entries(scheduledRecords).forEach(([key, record]: [string, any]) => {
      if (record && record.status === 'recording') {
        recordingScheduleKey = key;
        recordingRecord = record;
      }
    });

    // If found a recording, store in localStorage
    if (recordingScheduleKey && recordingRecord) {
      // Prevent duplicate handling
      if (recordingHandledRef.current === recordingScheduleKey) return;
      recordingHandledRef.current = recordingScheduleKey;

      // Store in localStorage for refresh persistence
      try {
        localStorage.setItem(`recordingStandalone:${standaloneId}`, standaloneId);
        localStorage.setItem(`recordingKey:${standaloneId}`, recordingScheduleKey);
      } catch {}
    }
  }, [scheduledRecords, standaloneId]);

  // Monitor scheduled records for "ready_to_upload" status -> show success for 5s, then reset
  const uploadReadyTimerRef = useRef<number | null>(null);
  const uploadReadyHandledRef = useRef<string>('');
  useEffect(() => {
    // Check if this standalone is currently recording
    let recordingInitiator = '';
    let recordingKey = '';
    try {
      recordingInitiator = localStorage.getItem(`recordingStandalone:${standaloneId}`) || '';
      recordingKey = localStorage.getItem(`recordingKey:${standaloneId}`) || '';
    } catch {}

    if (recordingInitiator !== standaloneId || !recordingKey) return;

    // Check if the recording is now ready_to_upload
    const recordData = scheduledRecords[recordingKey];
    if (!recordData || recordData.status !== 'ready_to_upload') return;

    // Prevent duplicate handling
    if (uploadReadyHandledRef.current === recordingKey) return;
    uploadReadyHandledRef.current = recordingKey;

    setStatusCard({ show: true, message: 'Ready to Upload', type: 'success' });

    let remaining = 5000;
    try {
      const key = `uploadReadyAt:${standaloneId}`;
      const existing = localStorage.getItem(key);
      if (existing) {
        const elapsed = Date.now() - new Date(existing).getTime();
        remaining = Math.max(0, 5000 - elapsed);
      } else {
        localStorage.setItem(key, new Date().toISOString());
      }
    } catch {}

    if (uploadReadyTimerRef.current) {
      window.clearTimeout(uploadReadyTimerRef.current);
      uploadReadyTimerRef.current = null;
    }

    const id = window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, {
          type: 'idle',
          duration_sec: 0,
          schedule_key: '',
          updated_at: now
        });
      } catch (error) {
        console.error('Failed to reset after upload ready:', error);
      } finally {
        setStatusCard({ show: false, message: '', type: 'loading' });
        recordingHandledRef.current = '';
        uploadReadyHandledRef.current = '';
        try {
          localStorage.removeItem(`uploadReadyAt:${standaloneId}`);
          localStorage.removeItem(`recordingStandalone:${standaloneId}`);
          localStorage.removeItem(`recordingKey:${standaloneId}`);
        } catch {}
      }
    }, remaining);
    uploadReadyTimerRef.current = id;

    return () => {
      if (uploadReadyTimerRef.current) {
        window.clearTimeout(uploadReadyTimerRef.current);
        uploadReadyTimerRef.current = null;
      }
    };
  }, [scheduledRecords, standaloneId]);

  // Handle mode changes - show appropriate status cards with progress type for instant
  useEffect(() => {
    // Check if we're in upload success window - don't override the success message
    const uploadSuccessAt = localStorage.getItem(`uploadSuccessAt:${standaloneId}`);
    const uploadInitiator = localStorage.getItem(`uploadingStandalone:${standaloneId}`) || '';
    const inUploadSuccess = uploadInitiator === standaloneId && uploadSuccessAt;
    
    if (mode.type === 'connect') {
      setStatusCard({ show: true, message: 'Connecting...', type: 'loading' });
    } else if (mode.type === 'location') {
      setStatusCard({ show: true, message: 'Getting location...', type: 'loading' });
    } else if (mode.type === 'instant') {
      setStatusCard({ show: true, message: 'Recording...', type: 'progress' });
    } else if (mode.type === 'schedule') {
      setStatusCard({ show: true, message: 'Scheduling...', type: 'loading' });
      try {
        localStorage.setItem(`schedulingStandalone:${standaloneId}`, standaloneId);
        localStorage.setItem(`schedulingKey:${standaloneId}`, mode.schedule_key || '');
        localStorage.setItem(`schedulingDuration:${standaloneId}`, String(mode.duration_sec || 0));
      } catch {}
    } else if (mode.type === 'upload_scheduled') {
      // Don't override if we're showing the success message
      if (!inUploadSuccess) {
        setStatusCard({ show: true, message: 'Uploading...', type: 'progress' });
      }
    } else if (mode.type === 'idle') {
      // Scheduled upload can continue while mode is idle; keep banner in progress state.
      if (hasActiveScheduledUploading) {
        setStatusCard({ show: true, message: 'Uploading...', type: 'progress' });
      } else if (hasActiveScheduledRecording) {
        // Check if there's an active scheduled recording
        const activeRecord = Object.entries(scheduledRecords).find(
          ([_, record]: [string, any]) => record.status === 'recording'
        );
        if (activeRecord) {
          const [scheduleKey, record] = activeRecord as [string, any];
          const scheduleDateTime = new Date(scheduleKey);
          const dateStr = scheduleDateTime.toLocaleDateString('en-US', { 
            year: 'numeric', 
            month: 'short', 
            day: 'numeric' 
          });
          const timeStr = scheduleDateTime.toLocaleTimeString('en-US', { 
            hour: '2-digit', 
            minute: '2-digit',
            hour12: false
          });
          const durationMin = Math.floor((record.duration_sec || 0) / 60);
          setStatusCard({ 
            show: true, 
            message: `Recording scheduled for ${dateStr} at ${timeStr} (${durationMin} min)`, 
            type: 'loading' 
          });
        }
      } else {
        // Check if we're in success windows or upload in progress
        const connectInitiator = localStorage.getItem(`connectingStandalone:${standaloneId}`) || '';
        const locationInitiator = localStorage.getItem(`locatingStandalone:${standaloneId}`) || '';
        const instantInitiator = localStorage.getItem(`instantStandalone:${standaloneId}`) || '';
        const scheduleInitiator = localStorage.getItem(`schedulingStandalone:${standaloneId}`) || '';
        const uploadInitiator = localStorage.getItem(`uploadingStandalone:${standaloneId}`) || '';
        
        const connectSuccessAt = localStorage.getItem(`connectSuccessAt:${standaloneId}`);
        const locationSuccessAt = localStorage.getItem(`locationSuccessAt:${standaloneId}`);
        const instantSuccessAt = localStorage.getItem(`instantSuccessAt:${standaloneId}`);
        const scheduleSuccessAt = localStorage.getItem(`scheduleSuccessAt:${standaloneId}`);
        const uploadReadyAt = localStorage.getItem(`uploadReadyAt:${standaloneId}`);
        const uploadSuccessAt = localStorage.getItem(`uploadSuccessAt:${standaloneId}`);
        
        const inConnectSuccess = connectInitiator === standaloneId && connectSuccessAt;
        const inLocationSuccess = locationInitiator === standaloneId && locationSuccessAt;
        const inInstantSuccess = instantInitiator === standaloneId && instantSuccessAt;
        const inScheduleSuccess = scheduleInitiator === standaloneId && scheduleSuccessAt;
        const inUploadReady = uploadReadyAt;
        const inUploadSuccess = uploadInitiator === standaloneId && uploadSuccessAt;
        // Don't close if everyday scheduling is still in progress
        let everydayInitiator = '';
        try { everydayInitiator = localStorage.getItem(`everydayScheduling:${standaloneId}`) || ''; } catch {}
        const inEverydayScheduling = everydayInitiator === standaloneId;

        if (!inConnectSuccess && !inLocationSuccess && !inInstantSuccess && !inScheduleSuccess && !inUploadReady && !inUploadSuccess && !inEverydayScheduling) {
          setStatusCard({ show: false, message: '', type: 'loading' });
          try {
            if (scheduleInitiator === standaloneId && !scheduleSuccessAt) {
              localStorage.removeItem(`schedulingStandalone:${standaloneId}`);
              localStorage.removeItem(`schedulingKey:${standaloneId}`);
              localStorage.removeItem(`schedulingDuration:${standaloneId}`);
            }
          } catch {}
        }
      }
    }
  }, [mode.type, mode.schedule_key, mode.duration_sec, activeStatus.status, standaloneId, hasActiveScheduledRecording, hasActiveScheduledUploading, scheduledRecords]);

  // Handle schedule success -> show success for 5s, then reset
  const scheduleSuccessTimerRef = useRef<number | null>(null);
  const scheduleSuccessHandledRef = useRef<string>('');
  useEffect(() => {
    let scheduleInitiator = '';
    let scheduleKey = '';
    try {
      scheduleInitiator = localStorage.getItem(`schedulingStandalone:${standaloneId}`) || '';
      scheduleKey = localStorage.getItem(`schedulingKey:${standaloneId}`) || '';
    } catch {}

    if (scheduleInitiator !== standaloneId || !scheduleKey) return;

    const recordData = scheduledRecords[scheduleKey];
    if (!recordData || recordData.status !== 'scheduled') return;

    if (scheduleSuccessHandledRef.current === scheduleKey) return;
    scheduleSuccessHandledRef.current = scheduleKey;

    setStatusCard({ show: true, message: 'Successfully Scheduled', type: 'success' });

    let remaining = 5000;
    try {
      const key = `scheduleSuccessAt:${standaloneId}`;
      const existing = localStorage.getItem(key);
      if (existing) {
        const elapsed = Date.now() - new Date(existing).getTime();
        remaining = Math.max(0, 5000 - elapsed);
      } else {
        localStorage.setItem(key, new Date().toISOString());
      }
    } catch {}

    if (scheduleSuccessTimerRef.current) {
      window.clearTimeout(scheduleSuccessTimerRef.current);
      scheduleSuccessTimerRef.current = null;
    }

    const id = window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, { type: 'idle', duration_sec: 0, schedule_key: '', updated_at: now });
      } catch (error) {
        console.error('Failed to reset after schedule:', error);
      } finally {
        setStatusCard({ show: false, message: '', type: 'loading' });
        scheduleSuccessHandledRef.current = '';
        try {
          localStorage.removeItem(`scheduleSuccessAt:${standaloneId}`);
          localStorage.removeItem(`schedulingStandalone:${standaloneId}`);
          localStorage.removeItem(`schedulingKey:${standaloneId}`);
          localStorage.removeItem(`schedulingDuration:${standaloneId}`);
        } catch {}
      }
    }, remaining);
    scheduleSuccessTimerRef.current = id;
  }, [scheduledRecords, standaloneId]);

  useEffect(() => {
    return () => {
      if (scheduleSuccessTimerRef.current) {
        window.clearTimeout(scheduleSuccessTimerRef.current);
        scheduleSuccessTimerRef.current = null;
      }
    };
  }, []);

  // Handle connection success -> show success for 5s, then reset
  const successTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!connectionStatus) return;

    const activeStandaloneId = localStorage.getItem(`connectingStandalone:${standaloneId}`) || '';
    if (activeStandaloneId !== standaloneId) return;

    setStatusCard({ show: true, message: 'Successfully connected', type: 'success' });

    let remaining = 5000;
    try {
      const key = `connectSuccessAt:${standaloneId}`;
      const existing = localStorage.getItem(key);
      if (existing) {
        const elapsed = Date.now() - new Date(existing).getTime();
        remaining = Math.max(0, 5000 - elapsed);
      } else {
        localStorage.setItem(key, new Date().toISOString());
      }
    } catch {}

    const id = window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, { type: 'idle', duration_sec: 0, schedule_key: '', updated_at: now });
        const standaloneRef = ref(database, `standalones/${standaloneId}`);
        await update(standaloneRef, { connection_status: false });
      } catch (error) {
        console.error('Failed to reset after connect success:', error);
      } finally {
        setStatusCard({ show: false, message: '', type: 'loading' });
        try {
          localStorage.removeItem(`connectSuccessAt:${standaloneId}`);
          localStorage.removeItem(`connectingStandalone:${standaloneId}`);
        } catch {}
      }
    }, remaining);
    successTimerRef.current = id;

    return () => {
      if (successTimerRef.current) {
        window.clearTimeout(successTimerRef.current);
        successTimerRef.current = null;
      }
    };
  }, [connectionStatus, standaloneId]);

  // Handle location success -> show success for 5s, then reset
  const locationSuccessTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const locatingInitiator = localStorage.getItem(`locatingStandalone:${standaloneId}`) || '';
    const isInitiator = locatingInitiator === standaloneId;
    if (!isInitiator) return;

    const isFlagTrue = standaloneInfo?.location_updated === true;
    if (!isFlagTrue) return;

    const locationSourceText = standaloneInfo?.location_source ? ` (${standaloneInfo.location_source})` : '';
    setStatusCard({ show: true, message: `Location updated${locationSourceText}`, type: 'success' });

    let remaining = 5000;
    try {
      const key = `locationSuccessAt:${standaloneId}`;
      const existing = localStorage.getItem(key);
      if (existing) {
        const elapsed = Date.now() - new Date(existing).getTime();
        remaining = Math.max(0, 5000 - elapsed);
      } else {
        localStorage.setItem(key, new Date().toISOString());
      }
    } catch {}

    if (locationSuccessTimerRef.current) {
      window.clearTimeout(locationSuccessTimerRef.current);
      locationSuccessTimerRef.current = null;
    }
    
    const id = window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, { type: 'idle', duration_sec: 0, schedule_key: '', updated_at: now });
        const infoRef = ref(database, `standalones/${standaloneId}/standaloneinfo`);
        await update(infoRef, { location_updated: false });
      } catch (error) {
        console.error('Failed to reset after location success:', error);
      } finally {
        setStatusCard({ show: false, message: '', type: 'loading' });
        try {
          localStorage.removeItem(`locationSuccessAt:${standaloneId}`);
          localStorage.removeItem(`locatingStandalone:${standaloneId}`);
        } catch {}
      }
    }, remaining);
    locationSuccessTimerRef.current = id;

    return () => {
      if (locationSuccessTimerRef.current) {
        window.clearTimeout(locationSuccessTimerRef.current);
        locationSuccessTimerRef.current = null;
      }
    };
  }, [standaloneInfo?.location_updated, standaloneId]);

  // Monitor active_status for upload completion -> show success for 5s, then reset
  const uploadSuccessTimerRef = useRef<number | null>(null);
  useEffect(() => {
    // Check if this standalone is uploading
    let uploadingInitiator = '';
    let uploadingKey = '';
    try {
      uploadingInitiator = localStorage.getItem(`uploadingStandalone:${standaloneId}`) || '';
      uploadingKey = localStorage.getItem(`uploadingKey:${standaloneId}`) || '';
    } catch {}

    if (uploadingInitiator !== standaloneId) return;
    if (!activeStatus || activeStatus.status !== 'completed') return;

    setStatusCard({ show: true, message: 'Schedule Uploading Completed', type: 'success' });

    let remaining = 5000;
    try {
      const key = `uploadSuccessAt:${standaloneId}`;
      const existing = localStorage.getItem(key);
      if (existing) {
        const elapsed = Date.now() - new Date(existing).getTime();
        remaining = Math.max(0, 5000 - elapsed);
      } else {
        localStorage.setItem(key, new Date().toISOString());
      }
    } catch {}

    if (uploadSuccessTimerRef.current) {
      window.clearTimeout(uploadSuccessTimerRef.current);
      uploadSuccessTimerRef.current = null;
    }

    const id = window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        
        // Update scheduled record status to "completed" in Firebase
        if (uploadingKey) {
          const recordRef = ref(database, `standalones/${standaloneId}/scheduled_records/${uploadingKey}`);
          await update(recordRef, { status: 'completed' });
        }
        
        // Reset mode and active_status
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, { type: 'idle', duration_sec: 0, schedule_key: '', updated_at: now });
        const statusRef = ref(database, `standalones/${standaloneId}/active_status`);
        await update(statusRef, { status: 'idle', progress: 0, total_files: 0, total_size_bytes: 0 });
      } catch (error) {
        console.error('Failed to reset after upload success:', error);
      } finally {
        setStatusCard({ show: false, message: '', type: 'loading' });
        try {
          localStorage.removeItem(`uploadSuccessAt:${standaloneId}`);
          localStorage.removeItem(`uploadingStandalone:${standaloneId}`);
          localStorage.removeItem(`uploadingKey:${standaloneId}`);
        } catch {}
      }
    }, remaining);
    uploadSuccessTimerRef.current = id;

    return () => {
      if (uploadSuccessTimerRef.current) {
        window.clearTimeout(uploadSuccessTimerRef.current);
        uploadSuccessTimerRef.current = null;
      }
    };
  }, [activeStatus.status, standaloneId]);

  // Fallback cleanup: if upload reaches completed but initiator keys are missing (e.g. after refresh),
  // still reset Firebase mode/active_status so the progress card does not remain stuck.
  const uploadFallbackHandledRef = useRef(false);
  useEffect(() => {
    if (!activeStatus || activeStatus.status !== 'completed') {
      uploadFallbackHandledRef.current = false;
      return;
    }

    // Primary flow already handles this case.
    const uploadingInitiator = localStorage.getItem(`uploadingStandalone:${standaloneId}`) || '';
    if (uploadingInitiator === standaloneId) return;

    // Only apply fallback when UI context looks like scheduled upload flow.
    const looksLikeScheduledUploadFlow =
      mode.type === 'upload_scheduled' ||
      statusCard.type === 'progress' ||
      Object.values(scheduledRecords).some((record: any) => record?.status === 'uploading');

    if (!looksLikeScheduledUploadFlow) return;
    if (uploadFallbackHandledRef.current) return;
    uploadFallbackHandledRef.current = true;

    const id = window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, { type: 'idle', duration_sec: 0, schedule_key: '', updated_at: now });
        const statusRef = ref(database, `standalones/${standaloneId}/active_status`);
        await update(statusRef, { status: 'idle', progress: 0, total_files: 0, total_size_bytes: 0 });
      } catch (error) {
        console.error('Fallback reset after upload completion failed:', error);
      } finally {
        setStatusCard({ show: false, message: '', type: 'loading' });
      }
    }, 1500);

    return () => window.clearTimeout(id);
  }, [activeStatus.status, standaloneId, mode.type, statusCard.type, scheduledRecords]);

  // Handle instant recording completion -> show success for 5s, then reset
  const instantSuccessTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const instantInitiator = localStorage.getItem(`instantStandalone:${standaloneId}`) || '';
    const isInitiator = instantInitiator === standaloneId;
    if (!isInitiator) return;
    if (activeStatus.status !== 'completed') return;

    setStatusCard({ show: true, message: 'Successfully recorded and uploaded', type: 'success' });

    let remaining = 5000;
    try {
      const key = `instantSuccessAt:${standaloneId}`;
      const existing = localStorage.getItem(key);
      if (existing) {
        const elapsed = Date.now() - new Date(existing).getTime();
        remaining = Math.max(0, 5000 - elapsed);
      } else {
        localStorage.setItem(key, new Date().toISOString());
      }
    } catch {}

    if (instantSuccessTimerRef.current) {
      window.clearTimeout(instantSuccessTimerRef.current);
      instantSuccessTimerRef.current = null;
    }

    const id = window.setTimeout(async () => {
      try {
        const now = new Date().toISOString();
        const modeRef = ref(database, `standalones/${standaloneId}/mode`);
        await update(modeRef, { type: 'idle', duration_sec: 0, schedule_key: '', updated_at: now });
        const statusRef = ref(database, `standalones/${standaloneId}/active_status`);
        await update(statusRef, { status: 'idle', progress: 0, total_files: 0, total_size_bytes: 0 });
      } catch (error) {
        console.error('Failed to reset after instant success:', error);
      } finally {
        setStatusCard({ show: false, message: '', type: 'loading' });
        try {
          localStorage.removeItem(`instantSuccessAt:${standaloneId}`);
          localStorage.removeItem(`instantStandalone:${standaloneId}`);
        } catch {}
      }
    }, remaining);
    instantSuccessTimerRef.current = id;

    return () => {
      if (instantSuccessTimerRef.current) {
        window.clearTimeout(instantSuccessTimerRef.current);
        instantSuccessTimerRef.current = null;
      }
    };
  }, [activeStatus.status, standaloneId]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = () => {
      if (showStandaloneMenu) {
        setShowStandaloneMenu(false);
      }
    };

    if (showStandaloneMenu) {
      document.addEventListener('click', handleClickOutside);
    }

    return () => {
      document.removeEventListener('click', handleClickOutside);
    };
  }, [showStandaloneMenu]);

  // Helper: parse a Firebase prediction folder key (with optional folder_info) into a batHistory entry
  const parsePredictionFolderKey = (key: string, info?: any) => {
    const parts = key.split('_');
    const standaloneNum = standaloneId.replace(/\D/g, '') || '1';
    const timestamp = parts.length >= 2 ? `${parts[0]}_${parts[1]}` : key;

    // Use stored folder_info if available, otherwise parse from key
    if (info) {
      return {
        id: key,
        name: info.name || `standalone${standaloneNum}_${timestamp}`,
        folderId: key,
        timestamp,
        date: info.date || '',
        time: info.time || '',
        fileCount: info.fileCount || 0,
        totalSize: info.totalSize || '0 B'
      };
    }

    const fileCount = parts.length >= 3 ? parseInt(parts[2]) || 0 : 0;
    const sizeBytes = parts.length >= 4 ? parseInt(parts[3]) || 0 : 0;
    const dateRaw = parts[0];
    const dateStr = dateRaw.length === 8 ? `${dateRaw.slice(0,2)}/${dateRaw.slice(2,4)}/${dateRaw.slice(4)}` : '';
    const timeRaw = parts.length >= 2 ? parts[1] : '';
    const timeStr = timeRaw.length === 4 ? `${timeRaw.slice(0,2)}:${timeRaw.slice(2)}` : timeRaw;
    return {
      id: key,
      name: `standalone${standaloneNum}_${timestamp}`,
      folderId: key,
      timestamp,
      date: dateStr,
      time: timeStr,
      fileCount,
      totalSize: formatBytes(sizeBytes)
    };
  };

  // Helper: fetch all folders from Drive and save folder info to Firebase
  const syncFoldersFromDrive = async (standaloneNum: string): Promise<any[]> => {
    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
    console.log(`🌐 [${standaloneId}] Fetching from Drive API: ${apiUrl}/api/standalone/folders/${standaloneNum}`);
    const response = await fetch(`${apiUrl}/api/standalone/folders/${standaloneNum}`);
    if (!response.ok) {
      console.error(`❌ [${standaloneId}] Failed to fetch from Drive: ${response.status}`);
      return [];
    }
    const data = await response.json();
    console.log(`📦 [${standaloneId}] Drive API response:`, { success: data.success, folderCount: data.folders?.length });
    if (!data.success || !data.folders) return [];

    const folders: any[] = [];
    const seenTimestamps = new Set<string>();
    // Pre-fetch existing Firebase keys so we can prefer them over a Drive-derived
    // "timestamp_0_0" phantom key (created when the backend silently fails to list
    // a folder's files and falls back to file_count=0 / total_size=0).
    let existingFirebaseKeys: { key: string; info: any }[] = [];
    try { existingFirebaseKeys = await getStandalonePredictionFolderKeys(standaloneId); } catch (e) { /* ignore */ }
    for (const folder of data.folders) {
      const ts = folder.timestamp;
      // Skip duplicates (same timestamp)
      if (seenTimestamps.has(ts)) continue;
      seenTimestamps.add(ts);
      const sizeBytes = folder.total_size || 0;
      const fileCount = folder.file_count || 0;
      const computedKey = `${ts}_${fileCount}_${sizeBytes}`;

      // If Drive returned 0 files, prefer an existing Firebase key with real data.
      const existingForTs = existingFirebaseKeys.find(({ key }) => key.startsWith(`${ts}_`));
      let folderKey: string;
      if (existingForTs && fileCount === 0) {
        folderKey = existingForTs.key;
      } else {
        folderKey = computedKey;
        if (fileCount > 0 || !existingForTs) {
          try {
            await createStandaloneFolderKey(standaloneId, folderKey);
          } catch (e) {
            console.error(`❌ [${standaloneId}] Failed to create folder key ${folderKey}:`, e);
          }
        }
      }

      const dateRaw = ts.split('_')[0] || '';
      const timeRaw = ts.split('_')[1] || '';
      const dateStr = dateRaw.length === 8 ? `${dateRaw.slice(0,2)}/${dateRaw.slice(2,4)}/${dateRaw.slice(4)}` : folder.date || '';
      const timeStr = timeRaw.length === 4 ? `${timeRaw.slice(0,2)}:${timeRaw.slice(2)}` : folder.time || '';

      folders.push({
        id: folderKey,
        name: folder.name,
        folderId: folderKey,
        timestamp: ts,
        date: dateStr,
        time: timeStr,
        fileCount: fileCount,
        totalSize: folder.total_size_formatted || '0 B'
      });
    }
    // Sort newest-first by parsing DDMMYYYY_HHMM correctly (day-first format, not lexicographic)
    const tsToMs = (ts: string) => {
      const p = ts.split('_');
      if (p.length >= 2 && p[0].length === 8) {
        const d = p[0], t = p[1];
        return new Date(+d.slice(4), +d.slice(2,4)-1, +d.slice(0,2), +(t.slice(0,2)||'0'), +(t.slice(2,4)||'0')).getTime();
      }
      return 0;
    };
    return folders.sort((a, b) => tsToMs(b.timestamp) - tsToMs(a.timestamp));
  };

  // Fetch standalone folders for Data History — lazy: only when dropdown is opened
  useEffect(() => {
    console.log(`🔄 [${standaloneId}] Data History effect - isHistoryCollapsed:`, isHistoryCollapsed, 'batHistory.length:', batHistory.length, 'foldersLoading:', foldersLoading);
    // Only fetch when the history section is open and we don't have data yet
    if (isHistoryCollapsed || batHistory.length > 0 || foldersLoading) return;

    const loadFolders = async () => {
      const standaloneNum = standaloneId.replace(/\D/g, '');
      console.log(`📂 [${standaloneId}] Loading folders... standaloneNum:`, standaloneNum);
      if (!standaloneNum) return;
      setFoldersLoading(true);
      try {
        // Step 1: Check Firebase predictions tree for existing folder keys (fast)
        console.log(`🔥 [${standaloneId}] Checking Firebase for prediction folder keys...`);
        const predictionKeys = await getStandalonePredictionFolderKeys(standaloneId);
        if (predictionKeys.length > 0) {
          const tsToMs2 = (ts: string) => {
            const p = ts.split('_');
            if (p.length >= 2 && p[0].length === 8) {
              const d = p[0], t = p[1];
              return new Date(+d.slice(4), +d.slice(2,4)-1, +d.slice(0,2), +(t.slice(0,2)||'0'), +(t.slice(2,4)||'0')).getTime();
            }
            return 0;
          };
          const folders = predictionKeys
            .map(({ key, info }) => parsePredictionFolderKey(key, info))
            .sort((a, b) => tsToMs2(b.timestamp) - tsToMs2(a.timestamp));
          console.log(`✅ [${standaloneId}] Loaded ${folders.length} folders from Firebase`);
          setBatHistory(folders);
          return;
        }
        // Step 2: No folders in Firebase yet → fetch from Drive
        console.log(`📂 [${standaloneId}] No folders in Firebase, fetching from Drive...`);
        const folders = await syncFoldersFromDrive(standaloneNum);
        console.log(`✅ [${standaloneId}] Got ${folders.length} folders from Drive`);
        setBatHistory(folders);
      } catch (error) {
        console.error(`❌ [${standaloneId}] Error loading folders:`, error);
        setBatHistory([]);
      } finally {
        setFoldersLoading(false);
      }
    };

    loadFolders();
  }, [standaloneId, isHistoryCollapsed]);

  // Re-sync: re-fetch all folders from Drive and sync with Firebase
  const handleReSync = async () => {
    const standaloneNum = standaloneId.replace(/\D/g, '');
    if (!standaloneNum || resyncingFolders) return;
    setResyncingFolders(true);
    try {
      // Get current Firebase keys
      const existingKeys = await getStandalonePredictionFolderKeys(standaloneId);

      // Fetch from Drive
      const folders = await syncFoldersFromDrive(standaloneNum);

      // Delete Firebase keys whose timestamp no longer exists in Drive.
      // Use timestamp-prefix matching (not exact key) so we don't accidentally
      // delete a "timestamp_N_SIZE" real key just because today Drive returned
      // "timestamp_0_0" for the same folder (intermittent Drive failure).
      const driveTimestampSet = new Set(folders.map((f: any) => f.timestamp));
      for (const { key } of existingKeys) {
        const keyTs = key.split('_').slice(0, 2).join('_');
        if (!driveTimestampSet.has(keyTs)) {
          try {
            await deleteStandaloneFolderKey(standaloneId, key);
            console.log(`🗑️ [${standaloneId}] Deleted removed folder: ${key}`);
          } catch (e) {
            console.error(`❌ [${standaloneId}] Failed to delete folder ${key}:`, e);
          }
        }
      }

      setBatHistory(folders);
      console.log(`✅ [${standaloneId}] Re-sync complete: ${folders.length} folders from Drive`);
    } catch (error) {
      console.error(`❌ [${standaloneId}] Re-sync error:`, error);
    } finally {
      setResyncingFolders(false);
    }
  };

  // Function to load audio files for a folder and process predictions (COPIED FROM CLIENT CARD)
  const loadFolderAudioFiles = async (folderId: string, folderName: string, forceRepredict = false) => {
    // Check if already loaded in state (even with partial predictions)
    if (!forceRepredict && folderAudioFiles[folderId] && folderAudioFiles[folderId].length > 0) {
      // Check if there are any files currently being processed
      const isProcessing = folderAudioFiles[folderId].some(f => f.processing);
      
      // Check if there are files that still need prediction
      const needsPrediction = folderAudioFiles[folderId].some(f => f.needs_prediction && !f.processing);
      
      if (isProcessing) {
        console.log(`⏸️ [${standaloneId}] Folder ${folderName} is being processed, skipping reload`);
        return;
      }
      
      if (!needsPrediction) {
        console.log(`✅ [${standaloneId}] All files predicted for ${folderName}, using cache`);
        return;
      }
      
      console.log(`🔄 [${standaloneId}] Found ${folderAudioFiles[folderId].filter(f => f.needs_prediction).length} files still need prediction`);
    }

    try {
      console.log(`📂 [${standaloneId}] Loading folder: ${folderName} (forceRepredict: ${forceRepredict})`);
      
      const { timestamp: _ts, folderKey, entries, standaloneNum } = await loadStandaloneFolderAudioWithPredictions({
        standaloneId,
        folderName
      });

      // Update state immediately with merged cache + waiting entries
      setFolderAudioFiles(prev => ({
        ...prev,
        [folderId]: entries
      }));

      const cachedCount = entries.filter(e => e.from_cache).length;
      const waitingCount = entries.filter(e => e.needs_prediction).length;
      console.log(`✅ [${standaloneId}] Loaded ${entries.length} files: ${cachedCount} cached, ${waitingCount} need prediction`);

      // Start SEQUENTIAL predictions for any entries that still need them
      const filesToPredict = entries
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.needs_prediction);

      if (filesToPredict.length > 0) {
        console.log(`🔬 [${standaloneId}] Starting SEQUENTIAL predictions for ${filesToPredict.length} files`);

        // Create new AbortController for this prediction batch
        abortControllerRef.current = new AbortController();
        const signal = abortControllerRef.current.signal;

        // Process predictions ONE BY ONE (sequentially)
        (async () => {
          for (const { entry, index } of filesToPredict) {
            // Check if cancelled
            if (signal.aborted) {
              console.log(`🚫 [${standaloneId}] Predictions cancelled - stopping at ${entry.file_name}`);
              break;
            }
            
            try {
              console.log(`🔬 [${standaloneId}] Predicting ${index + 1}/${filesToPredict.length}: ${entry.file_name}`);
              
              // Mark as processing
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

              // Predict and save to Firebase using folderKey (with abort signal)
              const updatedEntry = await predictStandaloneSingleAudio({
                standaloneId,
                standaloneNum,
                folderKey,
                audio: entry,
                signal // Pass signal for cancellation
              });

              // Update UI immediately after each prediction
              setFolderAudioFiles(prev => {
                const updated = [...(prev[folderId] || [])];
                if (updated[index]) {
                  updated[index] = updatedEntry;
                }
                return { ...prev, [folderId]: updated };
              });
              
              console.log(`✅ [${standaloneId}] Completed ${index + 1}/${filesToPredict.length}: ${entry.file_name}`);
            } catch (err) {
              // Skip abort errors (expected when cancelling)
              if (err instanceof Error && err.name === 'AbortError') {
                console.log(`🚫 [${standaloneId}] Prediction cancelled for ${entry.file_name}`);
                break;
              }
              
              console.error(`❌ [${standaloneId}] Prediction error for ${entry.file_name}:`, err);
              
              // Mark as error in UI
              setFolderAudioFiles(prev => {
                const updated = [...(prev[folderId] || [])];
                if (updated[index]) {
                  updated[index] = {
                    ...updated[index],
                    processing: false,
                    predicted_species: 'Error',
                    error: err instanceof Error ? err.message : 'Unknown error'
                  } as StandaloneFolderAudioEntry;
                }
                return { ...prev, [folderId]: updated };
              });
            }
          }
          console.log(`🎉 [${standaloneId}] All predictions completed for ${folderName}`);
        })();
      }
    } catch (error) {
      console.error(`❌ [${standaloneId}] Error loading folder:`, error);
      setFolderAudioFiles(prev => ({
        ...prev,
        [folderId]: []
      }));
    }
  };

  // Toggle folder expansion (COPIED FROM CLIENT CARD)
  const toggleFolderExpansion = async (folder: any) => {
    if (expandedFolderId === folder.id) {
      setExpandedFolderId(null);
    } else {
      setExpandedFolderId(folder.id);
      
      // Only load if not already loaded
      if (!folderAudioFiles[folder.id] || folderAudioFiles[folder.id].length === 0) {
        setLoadingFolderAudio(folder.id); // Show loading state
        try {
          await loadFolderAudioFiles(folder.id, folder.name);
        } finally {
          setLoadingFolderAudio(null); // Clear loading state
        }
      }
    }
  };

  // Re-predict a single audio file
  const repredictSingleFile = async (folder: any, file: StandaloneFolderAudioEntry) => {
    if (!folder || !file) return;
    
    // folder.id IS the folderKey (e.g. "15082026_1430_5_2411648")
    const folderKey = folder.id;
    const standaloneNum = standaloneId.replace(/\D/g, '') || '1';
    
    // Update state to show loading
    setFolderAudioFiles(prev => ({
      ...prev,
      [folder.id]: prev[folder.id]?.map(f => 
        f.file_id === file.file_id ? { ...f, processing: true } : f
      ) || []
    }));

    try {
      const result = await repredictStandaloneSingleAudio({
        standaloneId,
        standaloneNum,
        folderKey,
        audio: file
      });
      
      // Update state with new prediction
      setFolderAudioFiles(prev => ({
        ...prev,
        [folder.id]: prev[folder.id]?.map(f => 
          f.file_id === file.file_id ? result : f
        ) || []
      }));
    } catch (error) {
      console.error('Error re-predicting file:', error);
      // Reset predicting state
      setFolderAudioFiles(prev => ({
        ...prev,
        [folder.id]: prev[folder.id]?.map(f => 
          f.file_id === file.file_id ? { ...f, processing: false, error: 'Prediction failed' } : f
        ) || []
      }));
    }
  };

  // Subscribe to standalone predictions updates
  useEffect(() => {
    if (!expandedFolderId || !batHistory.length) return;
    
    const folder = batHistory.find(f => f.id === expandedFolderId);
    if (!folder) return;
    
    const unsubscribe = subscribeToStandalonePredictions(
      standaloneId,
      (predictions: any) => {
        if (!predictions) return;
        
        // Extract timestamp from folder name
        const timestamp = folder.name.toLowerCase().split('_').slice(1).join('_');
        const folderPredictions = predictions[timestamp];
        if (!folderPredictions) return;
        
        setFolderAudioFiles(prev => {
          const currentFiles = prev[expandedFolderId] || [];
          return {
            ...prev,
            [expandedFolderId]: currentFiles.map(file => {
              // Extract bat number from file_name: "bat_1014.wav" -> "1014"
              const batMatch = file.file_name.match(/bat[_]?(\d+)/i);
              const batNum = batMatch ? batMatch[1] : file.file_name.replace('.wav', '');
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
                  ...file, 
                  species: predsArray,
                  predicted_species: predsArray[0]?.species || 'Unknown',
                  confidence: predsArray[0]?.confidence || 0,
                  from_cache: true,
                  needs_prediction: false 
                };
              }
              return file;
            })
          };
        });
      }
    );
    
    return unsubscribe;
  }, [expandedFolderId, batHistory, standaloneId]);

  // Handle maximize for scheduled records
  const handleMaximizeScheduled = () => {
    // Convert scheduledRecords object to array format for the maximize page
    // Match the exact format used in the small table in StandaloneCard
    const recordsArray = Object.entries(scheduledRecords || {})
      .filter(([key]) => key !== '_placeholder')
      .map(([key, record]: [string, any]) => {
        // Parse the scheduleKey (ISO date string) to extract date and time
        const scheduleDateTime = new Date(key);
        const dateStr = scheduleDateTime.toLocaleDateString('en-US', { 
          month: 'short', 
          day: 'numeric' 
        });
        const timeStr = scheduleDateTime.toLocaleTimeString('en-US', { 
          hour: '2-digit', 
          minute: '2-digit',
          hour12: false
        });
        const durationMin = Math.floor((record.duration_sec || 0) / 60);
        
        return {
          scheduleKey: key,
          date: dateStr,
          time: timeStr,
          duration: durationMin,
          status: record.status || 'pending'
        };
      });

    navigate(`/standalone/${standaloneId}/scheduled-recordings`, {
      state: {
        data: recordsArray,
        standaloneName,
        standaloneId
      }
    });
  };

  // Handle maximize for data history
  const handleMaximizeHistory = () => {
    const normalizedFolders = batHistory.map(folder => {
      const p = (folder.id || '').split('_');
      const d = p[0] || '', t = p[1] || '';
      const normDate = d.length === 8 ? `${d.slice(0,2)}/${d.slice(2,4)}/${d.slice(4)}` : (folder.date || '-');
      const normTime = t.length === 4 ? `${t.slice(0,2)}:${t.slice(2)}` : (folder.time || '-');
      return { ...folder, date: normDate, time: normTime };
    });
    navigate(`/standalone/${standaloneId}/data-history`, {
      state: {
        standaloneId,
        standaloneName,
        folders: normalizedFolders
      }
    });
  };

  // Button handlers
  const handleConnect = async () => {
    try {
      setStatusCard({ show: true, message: 'Connecting...', type: 'loading' });
      localStorage.setItem(`connectingStandalone:${standaloneId}`, standaloneId);
      await setStandaloneConnectCommand(standaloneId);
    } catch (error) {
      console.error('Failed to send connect command:', error);
      setStatusCard({ show: false, message: '', type: 'loading' });
    }
  };

  const handleLocation = async () => {
    try {
      setStatusCard({ show: true, message: 'Getting location...', type: 'loading' });
      localStorage.setItem(`locatingStandalone:${standaloneId}`, standaloneId);
      await setStandaloneLocationCommand(standaloneId);
    } catch (error) {
      console.error('Failed to send location command:', error);
      setStatusCard({ show: false, message: '', type: 'loading' });
    }
  };

  const handleInstant = async () => {
    const durationMinutes = parseInt(instantDuration);
    if (isNaN(durationMinutes) || durationMinutes <= 0) {
      alert('Please enter a valid duration in minutes');
      return;
    }
    try {
      setShowInstantModal(false);
      setInstantDuration('1');
      const durationSeconds = durationMinutes * 60;
      setStatusCard({ show: true, message: 'Starting recording...', type: 'loading' });
      localStorage.setItem(`instantStandalone:${standaloneId}`, standaloneId);
      await setStandaloneInstantCommand(standaloneId, durationSeconds);
    } catch (error) {
      console.error('Failed to send instant command:', error);
      setStatusCard({ show: false, message: '', type: 'loading' });
    }
  };

  // Check for scheduling conflicts with 3-minute buffer
  const checkScheduleConflict = (newStartTime: Date, newDurationMin: number) => {
    const BUFFER_MINUTES = 3;
    const newEndTime = new Date(newStartTime.getTime() + newDurationMin * 60000);
    const newStartWithBuffer = new Date(newStartTime.getTime() - BUFFER_MINUTES * 60000);
    const newEndWithBuffer = new Date(newEndTime.getTime() + BUFFER_MINUTES * 60000);

    const conflicts: Array<{time: string, duration: number, blockedRange: string}> = [];
    const availableSlots: string[] = [];

    // Check all existing schedules
    Object.entries(scheduledRecords).forEach(([key, record]: [string, any]) => {
      if (key === '_placeholder') return;
      
      const existingStart = new Date(key);
      const existingDurationMin = Math.floor((record.duration_sec || 0) / 60);
      const existingEnd = new Date(existingStart.getTime() + existingDurationMin * 60000);
      const existingStartWithBuffer = new Date(existingStart.getTime() - BUFFER_MINUTES * 60000);
      const existingEndWithBuffer = new Date(existingEnd.getTime() + BUFFER_MINUTES * 60000);

      // Check if ranges overlap
      if (newStartWithBuffer < existingEndWithBuffer && newEndWithBuffer > existingStartWithBuffer) {
        const blockedStart = existingStartWithBuffer.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        const blockedEnd = existingEndWithBuffer.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        
        conflicts.push({
          time: existingStart.toLocaleString('en-US', { 
            month: 'short', day: 'numeric', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: false
          }),
          duration: existingDurationMin,
          blockedRange: `${blockedStart} - ${blockedEnd}`
        });
      }
    });

    return { hasConflict: conflicts.length > 0, conflicts };
  };

  const handleSchedule = async () => {
    if (!scheduleDate || !scheduleTime || !scheduleEndDate || !scheduleEndTime) {
      alert('Please select start and end date/time');
      return;
    }

    if (!isValid24HourTime(scheduleTime) || !isValid24HourTime(scheduleEndTime)) {
      alert('Please use 24-hour time format HH:mm (example: 07:30 or 19:45)');
      return;
    }

    if (recordEveryday) {
      // Per-day sessions: duration = startTime → endTime on each day
      const refStart = new Date(`${scheduleDate}T${scheduleTime}:00`);
      const refEnd = new Date(`${scheduleDate}T${scheduleEndTime}:00`);
      const durationMinutes = Math.round((refEnd.getTime() - refStart.getTime()) / 60000);
      if (durationMinutes <= 0) {
        alert('End time must be after start time');
        return;
      }
      const startD = new Date(scheduleDate);
      const endD = new Date(scheduleEndDate);
      if (startD > endD) {
        alert('Start date must be before or equal to end date');
        return;
      }
      const durationSeconds = durationMinutes * 60;
      const days: string[] = [];
      const cursor = new Date(startD);
      const pad = (n: number) => String(n).padStart(2, '0');
      while (cursor <= endD) {
        days.push(`${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`);
        cursor.setDate(cursor.getDate() + 1);
      }

      // Conflict check for every day globally (against all existing scheduled records)
      let allConflicts: Array<{time: string, duration: number, blockedRange: string}> = [];
      for (const day of days) {
        const dayKey = `${day}T${scheduleTime}:00`;
        const { hasConflict, conflicts } = checkScheduleConflict(new Date(dayKey), durationMinutes);
        if (hasConflict) allConflicts = [...allConflicts, ...conflicts];
      }
      if (allConflicts.length > 0) {
        setConflictData(allConflicts);
        setShowConflictModal(true);
        return;
      }

      const dayKeys = days.map(day => `${day}T${scheduleTime}:00`);
      const tag = { keys: dayKeys, durationSec: durationSeconds };
      setShowScheduleModal(false);
      setScheduleDate('');
      setScheduleTime('');
      setScheduleEndDate('');
      setScheduleEndTime('');
      setRecordEveryday(false);
      setEverydayTag(tag);
      // Persist to Firebase so tag survives page refresh
      await update(ref(database, `standalones/${standaloneId}`), { everyday_schedule_tag: tag }).catch(() => {});
      setStatusCard({ show: true, message: 'Scheduling...', type: 'loading' });
      try { localStorage.setItem(`everydayScheduling:${standaloneId}`, standaloneId); } catch {}
      for (const dayKey of dayKeys) {
        setStandaloneScheduleCommand(standaloneId, durationSeconds, dayKey).catch(error => {
          console.error('Failed to send schedule command:', error);
        });
      }
      return;
    }

    // Single session
    const scheduleKey = `${scheduleDate}T${scheduleTime}:00`;
    const endKey = `${scheduleEndDate}T${scheduleEndTime}:00`;
    const durationMinutes = Math.round((new Date(endKey).getTime() - new Date(scheduleKey).getTime()) / 60000);
    if (durationMinutes <= 0) {
      alert('End time must be after start time');
      return;
    }

    try {
      const newStartTime = new Date(scheduleKey);

      // Check for conflicts
      const { hasConflict, conflicts } = checkScheduleConflict(newStartTime, durationMinutes);

      if (hasConflict) {
        setConflictData(conflicts);
        setShowConflictModal(true);
        return;
      }
      const durationSeconds = durationMinutes * 60;

      setEverydayTag(null);
      update(ref(database, `standalones/${standaloneId}`), { everyday_schedule_tag: null }).catch(() => {});
      setShowScheduleModal(false);
      setScheduleDate('');
      setScheduleTime('');
      setScheduleEndDate('');
      setScheduleEndTime('');

      setStatusCard({ show: true, message: 'Scheduling...', type: 'loading' });
      localStorage.setItem(`schedulingStandalone:${standaloneId}`, standaloneId);
      localStorage.setItem(`schedulingKey:${standaloneId}`, scheduleKey);
      localStorage.setItem(`schedulingDuration:${standaloneId}`, String(durationSeconds));

      await setStandaloneScheduleCommand(standaloneId, durationSeconds, scheduleKey);
    } catch (error) {
      console.error('Failed to process schedule:', error);
      setStatusCard({ show: false, message: '', type: 'loading' });
      try {
        localStorage.removeItem(`schedulingStandalone:${standaloneId}`);
        localStorage.removeItem(`schedulingKey:${standaloneId}`);
        localStorage.removeItem(`schedulingDuration:${standaloneId}`);
      } catch {}
    }
  };

  const handleUpload = async (scheduleKey: string) => {
    try {
      const now = new Date().toISOString();
      
      // Store in localStorage first
      try {
        localStorage.setItem(`uploadingStandalone:${standaloneId}`, standaloneId);
        localStorage.setItem(`uploadingKey:${standaloneId}`, scheduleKey);
      } catch {}
      
      // Update local mode state immediately for instant UI feedback
      setMode({
        type: 'upload_scheduled',
        duration_sec: 0,
        schedule_key: scheduleKey,
        updated_at: now
      });
      
      // Show status card after mode state is set
      setStatusCard({ show: true, message: 'Uploading...', type: 'progress' });
      
      // Update mode to upload_scheduled in Firebase
      const modeRef = ref(database, `standalones/${standaloneId}/mode`);
      await update(modeRef, {
        type: 'upload_scheduled',
        duration_sec: 0,
        schedule_key: scheduleKey,
        updated_at: now
      });
      
      // Send command to Firebase
      await setStandaloneUploadCommand(standaloneId, scheduleKey);
      console.log('Upload command sent for schedule:', scheduleKey);
    } catch (error) {
      console.error('Failed to send upload command:', error);
      setStatusCard({ show: false, message: '', type: 'loading' });
    }
  };

  const handleResetStandalone = async () => {
    if (window.confirm(`Are you sure you want to reset ${standaloneName}?`)) {
      try {
        setMode({ type: 'idle', duration_sec: 0, schedule_key: '', updated_at: new Date().toISOString() });
        setShowStandaloneMenu(false);
        setStatusCard({ show: false, message: '', type: 'loading' });
        await resetStandalone(standaloneId);
        console.log('Standalone reset successfully');
      } catch (error) {
        console.error('Failed to reset standalone:', error);
      }
    }
  };

  const handleEditLocationClick = () => {
    setEditLat(standaloneInfo.lat?.toString() || '0');
    setEditLong(standaloneInfo.long?.toString() || '0');
    setEditLocationName(standaloneInfo.location_name || 'Not set');
    setShowEditLocationModal(true);
  };

  const handleSaveLocation = async () => {
    try {
      const lat = parseFloat(editLat);
      const long = parseFloat(editLong);
      
      if (isNaN(lat) || isNaN(long)) {
        alert('Please enter valid latitude and longitude');
        return;
      }
      
      const standaloneInfoRef = ref(database, `standalones/${standaloneId}/standaloneinfo`);
      await update(standaloneInfoRef, {
        lat: lat,
        long: long,
        location_name: editLocationName || 'Not set'
      });
      
      setShowEditLocationModal(false);
      console.log('Location updated successfully');
    } catch (error) {
      console.error('Failed to update location:', error);
      alert('Failed to update location');
    }
  };

  // Format location display
  const locationDisplay = standaloneInfo.location_name && standaloneInfo.location_name !== 'Not set'
    ? standaloneInfo.location_name
    : 'Location not set';
  const hasLocation = standaloneInfo.lat && standaloneInfo.long && 
    standaloneInfo.lat !== 0 && standaloneInfo.long !== 0;

  return (
    <div className={`bg-white rounded-xl border shadow-sm transition-all duration-300 ${
      isBusy ? 'border-amber-500 ring-2 ring-amber-200' : 'border-slate-700'
    }`}>
      {/* Standalone Header - Dropdown like server */}
      <div
        className={`bg-[#0D6979] px-4 py-4 text-white cursor-pointer hover:bg-[#0a5460] transition-all ${isExpanded ? 'rounded-t-xl' : 'rounded-xl'}`}
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              {isExpanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-base">{standaloneName}</h2>
                {isBusy && (
                  <span className="px-2 py-0.5 bg-amber-400 text-amber-900 text-xs rounded-full font-medium">
                    Active
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-cyan-100 text-xs">
                {hasLocation ? (
                  <a
                    href={`https://www.google.com/maps?q=${standaloneInfo.lat},${standaloneInfo.long}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-white"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {locationDisplay}
                  </a>
                ) : (
                  <span>{locationDisplay}</span>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleEditLocationClick();
                  }}
                  className="ml-1 p-0.5 hover:bg-cyan-500/30 rounded transition-colors"
                  title="Edit location"
                >
                  <Edit className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Four Action Buttons */}
            <button
              onClick={(e) => { e.stopPropagation(); handleConnect(); }}
              disabled={isDisabled}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                isDisabled
                  ? 'bg-gray-400/30 text-gray-400 cursor-not-allowed'
                  : 'bg-blue-500/20 text-blue-100 hover:bg-blue-500/30 border border-blue-400/30'
              }`}
            >
              <Link className="w-4 h-4" />
              Connect
            </button>

            <button
              onClick={(e) => { e.stopPropagation(); handleLocation(); }}
              disabled={isDisabled}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                isDisabled
                  ? 'bg-gray-400/30 text-gray-400 cursor-not-allowed'
                  : 'bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30 border border-cyan-400/30'
              }`}
            >
              <MapPin className="w-4 h-4" />
              Location
            </button>

            <button
              onClick={(e) => { e.stopPropagation(); setShowInstantModal(true); }}
              disabled={isDisabled}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                isDisabled
                  ? 'bg-gray-400/30 text-gray-400 cursor-not-allowed'
                  : 'bg-green-500/20 text-green-100 hover:bg-green-500/30 border border-green-400/30'
              }`}
            >
              <PlayCircle className="w-4 h-4" />
              Instant
            </button>

            <button
              onClick={(e) => { e.stopPropagation(); setShowScheduleModal(true); }}
              disabled={isDisabled}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                isDisabled
                  ? 'bg-gray-400/30 text-gray-400 cursor-not-allowed'
                  : 'bg-orange-500/20 text-orange-100 hover:bg-orange-500/30 border border-orange-400/30'
              }`}
            >
              <Calendar className="w-4 h-4" />
              Schedule
            </button>

            {/* Three-dot Menu Button */}
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowStandaloneMenu(!showStandaloneMenu);
                }}
                className="w-8 h-8 rounded-md border border-cyan-400/30 flex items-center justify-center transition-colors hover:bg-cyan-500/30 text-cyan-100 hover:text-white"
                title="Standalone options"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {showStandaloneMenu && (
                <div 
                  className="absolute right-0 top-full mt-1 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-50 min-w-[150px]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleResetStandalone();
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50 transition-colors"
                  >
                    Reset Standalone
                  </button>
                </div>
              )}
            </div>

            {/* Delete Button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              disabled={isDisabled}
              className={`w-8 h-8 rounded-md border flex items-center justify-center transition-colors ${
                isDisabled
                  ? 'border-purple-400/30 text-purple-400 cursor-not-allowed'
                  : 'border-purple-400/30 text-purple-200 hover:bg-purple-500/30 hover:text-red-300'
              }`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Expanded Content */}
      {isExpanded && (
        <div className="p-4">
          {/* Status Card */}
          {statusCard.show && (
            <>
              {statusCard.type === 'progress' ? (
                <div className="mb-3 px-4 py-4 rounded-lg text-sm bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200">
                  {/* Progress Flow for instant and upload_scheduled */}
                  <div className="space-y-3">
                    {/* Connecting Stage - for both instant and upload_scheduled */}
                    {(mode.type === 'instant' || mode.type === 'upload_scheduled') && (
                      <div className="flex items-center gap-3">
                        {effectiveActiveStatus.status === 'idle' || (effectiveActiveStatus.status !== 'recording' && effectiveActiveStatus.status !== 'uploading' && effectiveActiveStatus.status !== 'completed') ? (
                          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                        ) : (
                          <CheckCircle className="w-5 h-5 text-green-600" />
                        )}
                        <span className="font-medium text-gray-700">Connecting...</span>
                        
                        {/* Schedule info badges for upload_scheduled mode - show during connecting */}
                        {mode.type === 'upload_scheduled' && mode.schedule_key && (
                          <div className="flex items-center gap-2 ml-auto flex-wrap">
                            <span className="px-2 py-0.5 bg-blue-500/20 text-blue-700 rounded-md text-[10px] font-medium border border-blue-400/30">
                              {mode.schedule_key}
                            </span>
                            <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-700 rounded-md text-[10px] font-medium border border-indigo-400/30">
                              {new Date(mode.schedule_key).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                            <span className="px-2 py-0.5 bg-purple-500/20 text-purple-700 rounded-md text-[10px] font-medium border border-purple-400/30">
                              {new Date(mode.schedule_key).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
                            </span>
                            <span className="px-2 py-0.5 bg-pink-500/20 text-pink-700 rounded-md text-[10px] font-medium border border-pink-400/30">
                              {(() => {
                                const record = scheduledRecords[mode.schedule_key];
                                return Math.floor(((record && record.duration_sec) || 0) / 60);
                              })()}min
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                    
                    {/* Recording Stage - only for instant */}
                    {mode.type === 'instant' && (effectiveActiveStatus.status === 'recording' || effectiveActiveStatus.status === 'uploading' || effectiveActiveStatus.status === 'completed') && (
                      <div className="flex items-center gap-3">
                        {effectiveActiveStatus.status === 'recording' ? (
                          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                        ) : (
                          <CheckCircle className="w-5 h-5 text-green-600" />
                        )}
                        <span className="font-medium text-gray-700">Recording</span>
                        {/* Duration chip - shown throughout recording → uploading → completed */}
                        {mode.duration_sec > 0 && (
                          <div className="flex items-center gap-2 ml-auto">
                            <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs font-medium">
                              {Math.floor(mode.duration_sec / 60)}min
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                    
                    {/* Uploading Stage - for both instant and upload_scheduled */}
                    {(effectiveActiveStatus.status === 'uploading' || effectiveActiveStatus.status === 'completed') && (
                      <div className="flex items-center gap-3">
                        {effectiveActiveStatus.status === 'uploading' ? (
                          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                        ) : (
                          <CheckCircle className="w-5 h-5 text-green-600" />
                        )}
                        <span className="font-medium text-gray-700">Uploading to DB</span>
                        
                        {/* File/size badges - show during uploading for both instant and upload_scheduled */}
                        {effectiveActiveStatus.status === 'uploading' && (
                          <div className="flex items-center gap-2 ml-auto">
                            <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs font-medium">
                              {effectiveActiveStatus.total_files} files
                            </span>
                            <span className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded text-xs font-medium">
                              {formatBytes(effectiveActiveStatus.total_size_bytes)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                    
                    {/* Completed Stage */}
                    {effectiveActiveStatus.status === 'completed' && (
                      <div className="flex items-center gap-3">
                        <CheckCircle className="w-5 h-5 text-green-600" />
                        <span className="font-medium text-green-700">Completed</span>
                      </div>
                    )}
                    
                    {/* Progress Bar */}
                    {effectiveActiveStatus.status !== 'idle' && (
                      <div className="mt-3 pt-3 border-t border-blue-200">
                        <div className="flex justify-between text-xs text-gray-600 mb-1">
                          <span>Progress: {effectiveActiveStatus.progress}%</span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2">
                          <div
                            className="bg-gradient-to-r from-blue-500 to-indigo-600 h-2 rounded-full transition-all duration-300"
                            style={{ width: `${effectiveActiveStatus.progress}%` }}
                          ></div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className={`mb-3 px-4 py-3 rounded-lg text-sm font-medium ${
                  statusCard.type === 'loading' 
                    ? 'bg-blue-50 text-blue-700 border border-blue-200' 
                    : 'bg-green-50 text-green-700 border border-green-200'
                }`}>
                  {/* Check if it's a scheduled recording status */}
                  {hasActiveScheduledRecording ? (
                    <>
                      {(() => {
                        const activeRecord = Object.entries(scheduledRecords).find(
                          ([_, record]: [string, any]) => record.status === 'recording'
                        );
                        if (activeRecord) {
                          const [scheduleKey, record] = activeRecord as [string, any];
                          const scheduleDateTime = new Date(scheduleKey);
                          const dateStr = scheduleDateTime.toLocaleDateString('en-US', { 
                            month: 'short', 
                            day: 'numeric', 
                            year: 'numeric' 
                          });
                          const timeStr = scheduleDateTime.toLocaleTimeString('en-US', { 
                            hour: '2-digit', 
                            minute: '2-digit',
                            hour12: false
                          });
                          const durationMin = Math.floor((record.duration_sec || 0) / 60);
                          
                          return (
                            <div className="flex items-center gap-3">
                              <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                              <span>Recording</span>
                              <div className="flex items-center gap-2 ml-auto">
                                <span className="px-2 py-0.5 bg-blue-500/20 text-blue-700 rounded-md text-[10px] font-medium border border-blue-400/30">
                                  {scheduleKey}
                                </span>
                                <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-700 rounded-md text-[10px] font-medium border border-indigo-400/30">
                                  {dateStr}
                                </span>
                                <span className="px-2 py-0.5 bg-purple-500/20 text-purple-700 rounded-md text-[10px] font-medium border border-purple-400/30">
                                  {timeStr}
                                </span>
                                <span className="px-2 py-0.5 bg-pink-500/20 text-pink-700 rounded-md text-[10px] font-medium border border-pink-400/30">
                                  {durationMin}min
                                </span>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </>
                  ) : (
                    <div className="flex items-center gap-3">
                      {statusCard.type === 'loading' ? (
                        <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                      ) : (
                        <CheckCircle className="w-5 h-5" />
                      )}
                      <span>{statusCard.message}</span>
                      {everydayTag ? (
                        (() => {
                          const summary = getEverydaySummaryChips(everydayTag);
                          if (!summary) return null;
                          return (
                            <div className="flex items-center gap-2 ml-auto flex-wrap">
                              <span className="px-2 py-0.5 bg-blue-500/20 text-blue-700 rounded-md text-[10px] font-medium border border-blue-400/30">
                                Everyday
                              </span>
                              <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-700 rounded-md text-[10px] font-medium border border-indigo-400/30">
                                {summary.dateRange}
                              </span>
                              <span className="px-2 py-0.5 bg-purple-500/20 text-purple-700 rounded-md text-[10px] font-medium border border-purple-400/30">
                                {summary.timeRange}
                              </span>
                            </div>
                          );
                        })()
                      ) : mode.type === 'schedule' && mode.schedule_key && (
                        <div className="flex items-center gap-2 ml-auto">
                          <span className="px-2 py-0.5 bg-blue-500/20 text-blue-700 rounded-md text-[10px] font-medium border border-blue-400/30">
                            {new Date(mode.schedule_key).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </span>
                          <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-700 rounded-md text-[10px] font-medium border border-indigo-400/30">
                            {new Date(mode.schedule_key).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
                          </span>
                          <span className="px-2 py-0.5 bg-purple-500/20 text-purple-700 rounded-md text-[10px] font-medium border border-purple-400/30">
                            {Math.floor(((scheduledRecords[mode.schedule_key]?.duration_sec) || mode.duration_sec || 0) / 60)}min
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Scheduled Records Table */}
          {Object.keys(scheduledRecords).filter(key => key !== '_placeholder').length > 0 && (
            <div className="border-t pt-3 mb-3">
              <div className="flex items-center justify-between mb-2">
                <button
                  onClick={() => setIsScheduledCollapsed(!isScheduledCollapsed)}
                  className="flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
                >
                  {isScheduledCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  Scheduled Recordings
                </button>
                {!isScheduledCollapsed && (
                  <button
                    onClick={handleMaximizeScheduled}
                    className="flex items-center gap-1 px-2 py-1 text-[10px] bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100 border border-emerald-200 transition-colors"
                    title="View all scheduled recordings"
                  >
                    <Maximize2 className="w-3 h-3" />
                    Maximize
                  </button>
                )}
              </div>
              {!isScheduledCollapsed && (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse table-fixed">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[25%]">Schedule ID</th>
                          <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Date</th>
                          <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Time</th>
                          <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Duration</th>
                          <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Status</th>
                          <th className="border border-slate-300 px-2 py-1.5 text-center font-semibold text-slate-700 w-[15%]">Upload</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(scheduledRecords)
                          .filter(([key]) => key !== '_placeholder')
                          .sort(([a], [b]) => b.localeCompare(a))
                          .slice(scheduledPage * SCHEDULED_PAGE_SIZE, (scheduledPage + 1) * SCHEDULED_PAGE_SIZE)
                          .map(([scheduleKey, record]: [string, any]) => {
                            const scheduleDateTime = new Date(scheduleKey);
                            const dateStr = scheduleDateTime.toLocaleDateString('en-US', { 
                              year: 'numeric', 
                              month: 'short', 
                              day: 'numeric' 
                            });
                            const timeStr = scheduleDateTime.toLocaleTimeString('en-US', { 
                              hour: '2-digit', 
                              minute: '2-digit',
                              hour12: false
                            });
                            const durationMin = Math.floor((record.duration_sec || 0) / 60);
                            
                            return (
                              <tr key={scheduleKey} className="hover:bg-slate-50">
                                <td className="border border-slate-300 px-2 py-1.5 text-blue-600 font-semibold">
                                  {scheduleKey}
                                </td>
                                <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{dateStr}</td>
                                <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{timeStr}</td>
                                <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{durationMin}min</td>
                                <td className="border border-slate-300 px-2 py-1.5">
                                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                    record.status === 'scheduled' ? 'bg-yellow-100 text-yellow-700' :
                                    record.status === 'recording' ? 'bg-blue-100 text-blue-700' :
                                    record.status === 'ready_to_upload' ? 'bg-green-100 text-green-700' :
                                    record.status === 'uploading' ? 'bg-orange-100 text-orange-700' :
                                    record.status === 'completed' ? 'bg-purple-100 text-purple-700' :
                                    'bg-gray-100 text-gray-700'
                                  }`}>
                                    {record.status}
                                  </span>
                                </td>
                                <td className="border border-slate-300 px-2 py-1.5 text-center">
                                  <button
                                    onClick={() => handleUpload(scheduleKey)}
                                    disabled={record.status !== 'ready_to_upload' || isDisabled || record.status === 'completed'}
                                    className={`px-2 py-0.5 rounded text-[10px] ${
                                      record.status === 'ready_to_upload' && !isDisabled
                                        ? 'bg-blue-600 text-white hover:bg-blue-700 cursor-pointer'
                                        : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                                    }`}
                                    title={
                                      record.status === 'completed' ? 'Completed' :
                                      record.status === 'ready_to_upload' && !isDisabled ? 'Upload to DB' : 
                                      'Upload (disabled)'
                                    }
                                  >
                                    Upload
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                  
                  {/* Pagination */}
                  {(() => {
                    const scheduledEntries = Object.entries(scheduledRecords).filter(([key]) => key !== '_placeholder');
                    const totalScheduledPages = Math.ceil(scheduledEntries.length / SCHEDULED_PAGE_SIZE);
                    return totalScheduledPages > 1 ? (
                      <div className="flex items-center justify-between mt-2">
                        <div className="text-[10px] text-gray-600">
                          Showing {scheduledPage * SCHEDULED_PAGE_SIZE + 1}-{Math.min((scheduledPage + 1) * SCHEDULED_PAGE_SIZE, scheduledEntries.length)} of {scheduledEntries.length}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setScheduledPage(Math.max(0, scheduledPage - 1))}
                            disabled={scheduledPage === 0}
                            className="p-1 rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            <ChevronLeft className="w-3 h-3" />
                          </button>
                          <span className="text-[10px] text-gray-600 px-2">
                            {scheduledPage + 1} / {totalScheduledPages}
                          </span>
                          <button
                            onClick={() => setScheduledPage(Math.min(totalScheduledPages - 1, scheduledPage + 1))}
                            disabled={scheduledPage >= totalScheduledPages - 1}
                            className="p-1 rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ) : null;
                  })()}
                </>
              )}
            </div>
          )}

          {/* Data History Section */}
          <div className="border-t pt-3">
            <div className="flex items-center justify-between mb-2">
              <button
                onClick={() => setIsHistoryCollapsed(!isHistoryCollapsed)}
                className="flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
              >
                {isHistoryCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                Data History
              </button>
              {!isHistoryCollapsed && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={handleReSync}
                    disabled={resyncingFolders || foldersLoading}
                    className="flex items-center gap-1 px-2 py-1 text-[10px] bg-blue-50 text-blue-700 rounded hover:bg-blue-100 border border-blue-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Check Drive for new folders"
                  >
                    <RefreshCw className={`w-3 h-3 ${resyncingFolders ? 'animate-spin' : ''}`} />
                    Re-sync
                  </button>
                  <button
                    onClick={handleMaximizeHistory}
                    disabled={batHistory.length === 0}
                    className="flex items-center gap-1 px-2 py-1 text-[10px] bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100 border border-emerald-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title="View all history"
                  >
                    <Maximize2 className="w-3 h-3" />
                    Maximize
                  </button>
                </div>
              )}
            </div>
            
            {!isHistoryCollapsed && (
              <>
                {foldersLoading ? (
                  <div className="text-center py-4 text-xs text-gray-500">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
                    Loading folders from Drive...
                  </div>
                ) : batHistory.length === 0 ? (
                  <div className="text-center py-4 text-xs text-gray-500">
                    No standalone recording folders found
                  </div>
                ) : (
                  <>
                  <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse table-fixed">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 px-1 py-1.5 text-left font-semibold text-slate-700 w-[3%]"></th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[22%]">Folder Name</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Date</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Time</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Files</th>
                        <th className="border border-slate-300 px-2 py-1.5 text-left font-semibold text-slate-700 w-[15%]">Size</th>
                        <th className="border border-slate-300 px-1 py-1.5 w-[15%] text-center font-semibold text-slate-700">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const startIdx = historyPage * HISTORY_PAGE_SIZE;
                        const endIdx = startIdx + HISTORY_PAGE_SIZE;
                        const parseFolderTs = (id: string) => {
                          const p = (id || '').split('_');
                          if (p.length >= 2 && p[0].length === 8) {
                            const d = p[0], t = p[1];
                            return new Date(parseInt(d.slice(4)), parseInt(d.slice(2,4))-1, parseInt(d.slice(0,2)),
                              parseInt(t.slice(0,2)||'0'), parseInt(t.slice(2,4)||'0')).getTime();
                          }
                          return 0;
                        };
                        const paginatedHistory = [...batHistory]
                          .sort((a, b) => parseFolderTs(b.id) - parseFolderTs(a.id))
                          .slice(startIdx, endIdx)
                          .map(folder => {
                            const p = (folder.id || '').split('_');
                            const d = p[0] || '', t = p[1] || '';
                            return {
                              ...folder,
                              date: d.length === 8 ? `${d.slice(0,2)}/${d.slice(2,4)}/${d.slice(4)}` : folder.date,
                              time: t.length === 4 ? `${t.slice(0,2)}:${t.slice(2)}` : folder.time,
                            };
                          });
                        
                        return paginatedHistory.map((folder, index) => (
                          <React.Fragment key={`${folder.id}-${index}`}>
                            {/* Folder Row */}
                            <tr className="hover:bg-emerald-50 transition-colors">
                              {/* Expand/Collapse Button */}
                              <td className="border border-slate-300 px-1 py-1.5 text-center">
                                <button
                                  onClick={() => toggleFolderExpansion(folder)}
                                  className="p-0.5 hover:bg-slate-200 rounded transition-colors"
                                >
                                  {loadingFolderAudio === folder.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin text-gray-600" />
                                  ) : expandedFolderId === folder.id ? (
                                    <ChevronDown className="w-3 h-3 text-slate-600" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3 text-slate-600" />
                                  )}
                                </button>
                              </td>
                              {/* Folder Name - Clickable to navigate */}
                              <td 
                                className="border border-slate-300 px-2 py-1.5 text-blue-600 font-semibold hover:underline cursor-pointer"
                                onClick={() => navigate(`/standalone/${standaloneId}/folder/${encodeURIComponent(folder.name)}`, {
                                  state: { folderName: folder.name, folderId: folder.id }
                                })}
                              >
                                {folder.name}
                              </td>
                              <td className="border border-slate-300 px-2 py-1.5 text-slate-700">
                                {folder.date || '-'}
                              </td>
                              <td className="border border-slate-300 px-2 py-1.5 text-slate-700">
                                {folder.time || '-'}
                              </td>
                              <td className="border border-slate-300 px-2 py-1.5 text-slate-700">
                                {folder.fileCount || 0}
                              </td>
                              <td className="border border-slate-300 px-2 py-1.5 text-slate-700">
                                {folder.totalSize || '0 B'}
                              </td>
                              <td className="border border-slate-300 px-1 py-1.5 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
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
                                    className="p-0.5 rounded hover:bg-blue-100 text-blue-600 transition disabled:opacity-60"
                                    title="Download folder as ZIP"
                                  >
                                    {downloadingFolders.has(folder.name)
                                      ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      : <Download className="w-3.5 h-3.5" />}
                                  </button>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteFolder(folder);
                                    }}
                                    disabled={deletingFolders.has(folder.name)}
                                    className="p-0.5 rounded hover:bg-red-100 text-red-600 transition disabled:opacity-60"
                                    title="Delete folder"
                                  >
                                    {deletingFolders.has(folder.name)
                                      ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      : <Trash2 className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              </td>
                            </tr>
                            {expandedFolderId === folder.id && (
                              <tr>
                                <td colSpan={7} className="border border-slate-300 p-0 bg-slate-50">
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
                                                      Processing...
                                                    </span>
                                                  ) : audio.predicted_species === 'Waiting' ? (
                                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-yellow-100 text-yellow-700">
                                                      Waiting...
                                                    </span>
                                                  ) : audio.predicted_species === 'No species detected' ? (
                                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">
                                                      No species detected
                                                    </span>
                                                  ) : audio.species && audio.species.length > 0 ? (
                                                    <>
                                                      {audio.species.slice(0, 5).map((sp: any, spIdx: number) => (
                                                        <span 
                                                          key={spIdx}
                                                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                                            spIdx === 0 ? 'bg-emerald-100 text-emerald-700' :
                                                            spIdx === 1 ? 'bg-blue-100 text-blue-700' :
                                                            spIdx === 2 ? 'bg-purple-100 text-purple-700' :
                                                            spIdx === 3 ? 'bg-orange-100 text-orange-700' :
                                                            'bg-pink-100 text-pink-700'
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
                                                  ) : audio.error ? (
                                                    <span className="text-red-500 italic text-[10px]" title={audio.error}>
                                                      Processing failed
                                                    </span>
                                                  ) : (
                                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-yellow-100 text-yellow-700">
                                                      Waiting...
                                                    </span>
                                                  )}
                                                </div>
                                              </td>
                                              <td className="border border-emerald-200 px-1 py-1 text-center">
                                                {!audio.processing && (
                                                  <button
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      repredictSingleFile(folder, audio);
                                                    }}
                                                    className="p-1 text-blue-600 hover:text-blue-800 rounded-full hover:bg-blue-50 transition-colors"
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
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>
                
                {/* Pagination Controls */}
                {(() => {
                  const totalHistoryPages = Math.ceil(batHistory.length / HISTORY_PAGE_SIZE);
                  return totalHistoryPages > 1 ? (
                    <div className="flex items-center justify-between mt-2">
                      <div className="text-[10px] text-gray-600">
                        Showing {historyPage * HISTORY_PAGE_SIZE + 1}-{Math.min((historyPage + 1) * HISTORY_PAGE_SIZE, batHistory.length)} of {batHistory.length}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setHistoryPage(Math.max(0, historyPage - 1))}
                          disabled={historyPage === 0}
                          className="p-1 rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          title="Previous page"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <span className="text-[10px] text-gray-600 px-2">
                          {historyPage + 1} / {totalHistoryPages}
                        </span>
                        <button
                          onClick={() => setHistoryPage(Math.min(totalHistoryPages - 1, historyPage + 1))}
                          disabled={historyPage >= totalHistoryPages - 1}
                          className="p-1 rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          title="Next page"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ) : null;
                })()}
                </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Instant Modal */}
      {showInstantModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h3 className="text-lg font-bold mb-4">Instant Recording</h3>
            <label className="block mb-4">
              <span className="text-sm font-medium text-gray-700">Duration (minutes)</span>
              <input
                type="number"
                value={instantDuration}
                onChange={(e) => setInstantDuration(e.target.value)}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md"
                min="1"
              />
            </label>
            <div className="flex gap-3">
              <button
                onClick={handleInstant}
                className="flex-1 px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700"
              >
                Start Recording
              </button>
              <button
                onClick={() => setShowInstantModal(false)}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Modal */}
      {showScheduleModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h3 className="text-lg font-bold mb-4">Schedule Recording</h3>
            <div className="flex gap-3 mb-4">
              <label className="flex-1">
                <span className="text-sm font-medium text-gray-700">Start Date</span>
                <input
                  type="date"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md"
                />
              </label>
              <label className="flex-1">
                <span className="text-sm font-medium text-gray-700">End Date</span>
                <input
                  type="date"
                  value={scheduleEndDate}
                  onChange={(e) => setScheduleEndDate(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md"
                />
              </label>
            </div>
            <div className="flex gap-3 mb-4">
              <label className="flex-1">
                <span className="text-sm font-medium text-gray-700">Start Time</span>
                <div className="mt-1 text-xs text-gray-500">Selected: {scheduleTime || '--:--'}</div>
                <div className="mt-1 flex items-center gap-2">
                  <select
                    value={scheduleTime ? scheduleTime.split(':')[0] : '00'}
                    onChange={(e) => {
                      const hour = e.target.value;
                      const minute = scheduleTime && scheduleTime.includes(':') ? scheduleTime.split(':')[1] : '00';
                      setScheduleTime(`${hour}:${minute}`);
                    }}
                    className="block w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    {HOUR_OPTIONS.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                  <span className="text-gray-500">:</span>
                  <select
                    value={scheduleTime ? scheduleTime.split(':')[1] : '00'}
                    onChange={(e) => {
                      const minute = e.target.value;
                      const hour = scheduleTime && scheduleTime.includes(':') ? scheduleTime.split(':')[0] : '00';
                      setScheduleTime(`${hour}:${minute}`);
                    }}
                    className="block w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    {MINUTE_OPTIONS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </label>
              <label className="flex-1">
                <span className="text-sm font-medium text-gray-700">End Time</span>
                <div className="mt-1 text-xs text-gray-500">Selected: {scheduleEndTime || '--:--'}</div>
                <div className="mt-1 flex items-center gap-2">
                  <select
                    value={scheduleEndTime ? scheduleEndTime.split(':')[0] : '00'}
                    onChange={(e) => {
                      const hour = e.target.value;
                      const minute = scheduleEndTime && scheduleEndTime.includes(':') ? scheduleEndTime.split(':')[1] : '00';
                      setScheduleEndTime(`${hour}:${minute}`);
                    }}
                    className="block w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    {HOUR_OPTIONS.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                  <span className="text-gray-500">:</span>
                  <select
                    value={scheduleEndTime ? scheduleEndTime.split(':')[1] : '00'}
                    onChange={(e) => {
                      const minute = e.target.value;
                      const hour = scheduleEndTime && scheduleEndTime.includes(':') ? scheduleEndTime.split(':')[0] : '00';
                      setScheduleEndTime(`${hour}:${minute}`);
                    }}
                    className="block w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    {MINUTE_OPTIONS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </label>
            </div>
            <label className="flex items-center gap-2 mb-4 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={recordEveryday}
                onChange={(e) => setRecordEveryday(e.target.checked)}
                className="w-4 h-4 accent-orange-600"
              />
              <span className="text-sm text-gray-700">Record every day at this time</span>
            </label>
            <div className="flex gap-3">
              <button
                onClick={handleSchedule}
                className="flex-1 px-4 py-2 bg-orange-600 text-white rounded-md hover:bg-orange-700"
              >
                Schedule
              </button>
              <button
                onClick={() => { setShowScheduleModal(false); setRecordEveryday(false); }}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Conflict Modal */}
      {showConflictModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full mx-4 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-red-500 to-orange-500 px-4 py-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-white" />
                  <h3 className="text-base font-bold text-white">Scheduling Conflict</h3>
                </div>
                <button
                  onClick={() => setShowConflictModal(false)}
                  className="text-white hover:bg-white hover:bg-opacity-20 rounded-full p-1 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="px-4 py-3">
              <p className="text-sm text-gray-600 mb-3">
                Overlaps with existing recordings:
              </p>
              
              <div className="space-y-2 mb-3">
                {conflictData.map((conflict, index) => (
                  <div key={index} className="bg-red-50 border border-red-200 rounded-md p-3">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-red-600 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-red-900">{conflict.time}, {conflict.duration}min</p>
                        <p className="text-xs text-red-700 mt-0.5 font-medium">
                          Blocked: {conflict.blockedRange}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Footer */}
            <div className="bg-gray-50 px-4 py-3">
              <button
                onClick={() => setShowConflictModal(false)}
                className="w-full px-4 py-2 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-lg hover:from-blue-700 hover:to-blue-800 text-sm font-medium transition-all"
              >
                Choose Different Time
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Location Modal */}
      {showEditLocationModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">Edit Standalone Location</h3>
              {standaloneInfo.location_source && (
                <span className="px-2 py-1 text-xs font-medium rounded bg-blue-100 text-blue-800">
                  Last Source: {standaloneInfo.location_source.toUpperCase()}
                </span>
              )}
            </div>
            <label className="block mb-4">
              <span className="text-sm font-medium text-gray-700">Location Name</span>
              <input
                type="text"
                value={editLocationName}
                onChange={(e) => setEditLocationName(e.target.value)}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="e.g., Branch Office"
              />
            </label>
            <label className="block mb-4">
              <span className="text-sm font-medium text-gray-700">Latitude</span>
              <input
                type="number"
                step="any"
                value={editLat}
                onChange={(e) => setEditLat(e.target.value)}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="e.g., 49.2827"
              />
            </label>
            <label className="block mb-4">
              <span className="text-sm font-medium text-gray-700">Longitude</span>
              <input
                type="number"
                step="any"
                value={editLong}
                onChange={(e) => setEditLong(e.target.value)}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="e.g., -123.1207"
              />
            </label>
            <div className="flex gap-3">
              <button
                onClick={handleSaveLocation}
                className="flex-1 px-4 py-2 bg-[#0D6979] text-white rounded-md hover:bg-[#0a5460]"
              >
                Save
              </button>
              <button
                onClick={() => setShowEditLocationModal(false)}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
