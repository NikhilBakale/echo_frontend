/**
 * STANDALONE FOLDER PREDICTIONS SERVICE
 * 
 * This is the source of truth for standalone devices:
 * 1. Loading folder audio files with cached predictions from Firebase
 * 2. Running predictions on audio files and saving to Firebase
 * 3. Ensuring all views (StandaloneCard, DataHistoryStandaloneMaximizePage, BatFolderDetailPage)
 *    use the exact same logic and Firebase paths
 * 
 * Firebase Structure:
 *   standalones/{standaloneId}/predictions/{timestamp}/{batNumber}/0,1,2...
 *   Example: standalones/standalone1/predictions/15082026_1430/1014/0/{s,c}
 * 
 * Drive Folder Format: standalone1_15082026_1430
 */

import { getStandaloneFolderPredictions, saveStandalonePrediction, getStandalonePredictionFolderKeys, createStandaloneFolderKey } from '../firebase';

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000').replace(/\/+$/, '');

// ============================================================================
// TYPES
// ============================================================================

export interface StandaloneFolderAudioEntry {
  file_id: string;
  file_name: string;
  size: number;
  species: Array<{ species: string; confidence: number }>;
  predicted_species: string;
  confidence: number;
  processing: boolean;
  from_cache: boolean;
  needs_prediction: boolean;
  error?: string;
}

export interface LoadStandaloneFolderArgs {
  standaloneId: string;   // Format: "standalone1" or "Standalone 1" or "1" - will be normalized
  folderName: string;     // Full folder name: "standalone1_15082026_1430"
  hintFolderKey?: string; // Optional pre-resolved folderKey from navigation state
}

export interface LoadedStandaloneFolderData {
  timestamp: string;          // Just the timestamp part: "15082026_1430"
  folderKey: string;          // Full prediction key: "15082026_1430_5_2411648"
  entries: StandaloneFolderAudioEntry[];
  standaloneNum: string;      // Just the number: "1"
}

export interface PredictStandaloneFileArgs {
  standaloneId: string;       // Format: "standalone1" or any - will be normalized
  standaloneNum: string;      // Just the number: "1"
  folderKey: string;          // Full prediction key: "15082026_1430_5_2411648"
  audio: StandaloneFolderAudioEntry;
  signal?: AbortSignal;       // For cancelling requests when navigating away
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Extract standalone number from various formats
 * "standalone1" -> "1"
 * "Standalone 1" -> "1"
 * "1" -> "1"
 */
export const extractStandaloneNum = (input: string): string => {
  if (!input) return '1';
  const match = input.match(/(\d+)/);
  return match ? match[1] : '1';
};

/**
 * Normalize standaloneId to consistent format: "standalone1"
 */
export const normalizeStandaloneId = (input: string): string => {
  const num = extractStandaloneNum(input);
  return `standalone${num}`;
};

/**
 * Extract timestamp from standalone folder name
 * "standalone1_15082026_1430" -> "15082026_1430"
 */
export const extractStandaloneTimestamp = (folderName: string): string => {
  const parts = folderName.toLowerCase().split('_');
  // Skip "standaloneX" part
  return parts.slice(1).join('_');
};

// ============================================================================
// MAIN API FUNCTIONS
// ============================================================================

/**
 * Load folder audio files with cached predictions from Firebase.
 * 
 * This function:
 * 1. Loads existing predictions from Firebase
 * 2. Lists audio files from Google Drive
 * 3. Merges them: cached files show species immediately, new files are marked "Waiting"
 * 
 * @param args - standaloneId, folderName
 * @returns LoadedStandaloneFolderData with entries array
 */
export const loadStandaloneFolderAudioWithPredictions = async (
  args: LoadStandaloneFolderArgs
): Promise<LoadedStandaloneFolderData> => {
  const { standaloneId, folderName } = args;

  // Normalize IDs to consistent format
  const normalizedStandaloneId = normalizeStandaloneId(standaloneId);
  const standaloneNum = extractStandaloneNum(standaloneId);
  const timestamp = extractStandaloneTimestamp(folderName);

  console.log(`📂 [standalonePredictions] Loading folder: ${folderName}`);
  console.log(`   standaloneId: ${normalizedStandaloneId}, timestamp: ${timestamp}`);

  // Step 1: List audio files from Google Drive (need file count + size to build folderKey)
  const apiUrl = `${API_BASE_URL}/api/standalone/folder/files`;
  
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      standalone_num: standaloneNum,
      folder_timestamp: timestamp
    })
  });

  if (!response.ok) {
    throw new Error(`Failed to list files: ${response.status}`);
  }

  const data = await response.json();
  const files = data.files || [];
  const fileCount = files.length;
  const totalSizeBytes = files.reduce((sum: number, f: any) => sum + (parseInt(f.size) || 0), 0);
  const computedFolderKey = `${timestamp}_${fileCount}_${totalSizeBytes}`;
  console.log(`📋 [standalonePredictions] Found ${fileCount} audio files, totalSize: ${totalSizeBytes}, computedFolderKey: ${computedFolderKey}`);

  // Resolve folderKey: prefer hintFolderKey > existing Firebase key > computed key
  let folderKey = computedFolderKey;
  const hintKey = args.hintFolderKey;
  try {
    if (hintKey && hintKey.startsWith(`${timestamp}_`)) {
      folderKey = hintKey;
      console.log(`🔑 [standalonePredictions] Using hintFolderKey from caller: ${folderKey}`);
    } else {
      const existingKeys = await getStandalonePredictionFolderKeys(normalizedStandaloneId);
      const match = existingKeys.find(({ key }) => key.startsWith(`${timestamp}_`));
      if (match) {
        folderKey = match.key;
        console.log(`🔑 [standalonePredictions] Reusing existing Firebase key: ${folderKey}`);
      } else if (fileCount > 0) {
        // Only register key if we have actual files — avoids writing a phantom
        // "timestamp_0_0" key when the Drive listing temporarily returns nothing.
        await createStandaloneFolderKey(normalizedStandaloneId, folderKey);
        console.log(`🔑 [standalonePredictions] Registered new Firebase key: ${folderKey}`);
      }
    }
  } catch (err) {
    console.warn('[standalonePredictions] Could not resolve Firebase folder key:', err);
  }

  // Step 2: Load existing predictions from Firebase using the full folderKey
  let existingPredictions: any = {};
  try {
    console.log(`🔍 [standalonePredictions] Step 2: Checking Firebase for cached predictions at ${folderKey}...`);
    existingPredictions = await getStandaloneFolderPredictions(normalizedStandaloneId, folderKey);
    let cacheCount = Object.keys(existingPredictions).length;
    // Fallback: try old timestamp-only key for backward compatibility
    if (cacheCount === 0) {
      console.log(`🔍 [standalonePredictions] No predictions at ${folderKey}, trying old key ${timestamp}...`);
      existingPredictions = await getStandaloneFolderPredictions(normalizedStandaloneId, timestamp);
      cacheCount = Object.keys(existingPredictions).length;
      if (cacheCount > 0) {
        console.log(`🔍 [standalonePredictions] Found ${cacheCount} predictions under old key ${timestamp}`);
      }
    } else {
      console.log(`🔍 [standalonePredictions] Found ${cacheCount} cached predictions for ${folderKey}`);
    }
  } catch (err) {
    console.warn('[standalonePredictions] Could not load existing predictions:', err);
  }

  // Step 3: Merge predictions with file list
  const entries: StandaloneFolderAudioEntry[] = files.map((file: any) => {
    // Derive the same key used by saveStandalonePrediction:
    //   "bat_1014.wav"                        -> "1014"
    //   "WSD_2026_std001_20260220_111606.wav" -> "WSD_2026_std001_20260220_111606"
    const nameWithoutExt = file.file_name.replace(/\.wav$/i, '');
    const batIdMatch = nameWithoutExt.match(/^bat_(\d+)$/i);
    const batNumber = batIdMatch ? batIdMatch[1] : nameWithoutExt;
    const existing = existingPredictions[batNumber];
    if (existing && existing.allSpecies && existing.allSpecies.length > 0) {
      // File has cached prediction
      return {
        file_id: file.file_id,
        file_name: file.file_name,
        size: file.size || 0,
        species: existing.allSpecies,
        predicted_species: existing.species || existing.allSpecies[0]?.species || 'Unknown',
        confidence: existing.confidence || existing.allSpecies[0]?.confidence || 0,
        processing: false,
        from_cache: true,
        needs_prediction: false
      };
    }
    // File needs prediction
    return {
      file_id: file.file_id,
      file_name: file.file_name,
      size: file.size || 0,
      species: [],
      predicted_species: 'Waiting',
      confidence: 0,
      processing: false,
      from_cache: false,
      needs_prediction: true
    };
  });

  const cachedCount = entries.filter(e => e.from_cache).length;
  const waitingCount = entries.filter(e => e.needs_prediction).length;
  console.log(`✅ [standalonePredictions] Loaded ${entries.length} files (${cachedCount} cached, ${waitingCount} waiting)`);

  return {
    timestamp,
    folderKey,
    entries,
    standaloneNum
  };
};

/**
 * Predict species for a single audio file and save to Firebase.
 * 
 * This function:
 * 1. Calls the backend /api/standalone/audio/predict endpoint
 * 2. On success, saves the prediction to Firebase
 * 3. Returns the updated StandaloneFolderAudioEntry
 * 
 * @param args - standaloneId, standaloneNum, timestamp, audio
 * @returns Updated StandaloneFolderAudioEntry with prediction results
 */
export const predictStandaloneSingleAudio = async (
  args: PredictStandaloneFileArgs
): Promise<StandaloneFolderAudioEntry> => {
  const { standaloneId, standaloneNum, folderKey, audio, signal } = args;

  // Normalize IDs
  const normalizedStandaloneId = normalizeStandaloneId(standaloneId);
  // Derive timestamp from folderKey for backend API (backend only needs timestamp)
  const timestamp = folderKey.split('_').slice(0, 2).join('_');

  console.log(`🔬 [standalonePredictions] Predicting: ${audio.file_name}`);
  console.log(`   standaloneId: ${normalizedStandaloneId}, folderKey: ${folderKey}, timestamp: ${timestamp}`);

  const predictApiUrl = `${API_BASE_URL}/api/standalone/audio/predict`;

  const response = await fetch(predictApiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file_id: audio.file_id,
      file_name: audio.file_name,
      standalone_num: standaloneNum,
      folder_timestamp: timestamp,
      skip_prediction: false  // Always force fresh ML prediction (no backend cache)
    }),
    signal // Pass abort signal for cancellation
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`❌ [standalonePredictions] Prediction failed: ${response.status}`, errorText);
    throw new Error(`Prediction failed: ${response.status}`);
  }

  const result = await response.json();
  console.log(`📊 [standalonePredictions] Result for ${audio.file_name}:`, {
    success: result.success,
    species_count: result.species?.length || 0,
    species: result.species,
    from_cache: result.from_cache
  });

  // Save to Firebase if prediction was successful
  if (result.success && result.species && result.species.length > 0) {
    // Derive batNumber the same way saveStandalonePrediction will store it:
    //   "bat_1014.wav"                        -> "1014"
    //   "WSD_2026_std001_20260220_111606.wav" -> "WSD_2026_std001_20260220_111606"
    const nameWithoutExt = audio.file_name.replace(/\.wav$/i, '');
    const batIdMatch = nameWithoutExt.match(/^bat_(\d+)$/i);
    const batNumber = batIdMatch ? batIdMatch[1] : nameWithoutExt;

    console.log(`💾 [standalonePredictions] Saving to Firebase: ${normalizedStandaloneId}/${folderKey}/${batNumber}`);

    try {
      await saveStandalonePrediction(
        normalizedStandaloneId,
        batNumber,
        result.species[0].species,
        result.species[0].confidence,
        new Date().toISOString(),
        result.call_parameters?.peak_freq || '',
        result.species,
        folderKey
      );
      // Ensure folder key is registered in data history
      await createStandaloneFolderKey(normalizedStandaloneId, folderKey);
      console.log(`✅ [standalonePredictions] Saved prediction for ${audio.file_name}`);
    } catch (err) {
      console.error('[standalonePredictions] Firebase save error:', err);
    }
  }

  // Return updated entry
  const updatedEntry = {
    file_id: audio.file_id,
    file_name: audio.file_name,
    size: audio.size,
    species: result.species || [],
    predicted_species:
      result.success && result.species && result.species.length > 0
        ? result.species[0].species
        : result.success
        ? 'No species detected'
        : 'Error',
    confidence:
      result.success && result.species && result.species.length > 0
        ? result.species[0].confidence
        : 0,
    processing: false,
    from_cache: result.from_cache || false,
    needs_prediction: false,
    error: result.success ? undefined : result.message || 'Prediction failed'
  };
  
  console.log(`✅ [standalonePredictions] Returning entry:`, {
    file_name: updatedEntry.file_name,
    predicted_species: updatedEntry.predicted_species,
    species_count: updatedEntry.species.length,
    from_cache: updatedEntry.from_cache
  });

  return updatedEntry;
};

/**
 * Force re-predict a standalone audio file: deletes existing spectrogram on Drive,
 * regenerates it, runs ML, uploads new spectrogram, saves to Firebase.
 *
 * Uses the dedicated /api/standalone/audio/repredict endpoint.
 */
export const repredictStandaloneSingleAudio = async (
  args: PredictStandaloneFileArgs
): Promise<StandaloneFolderAudioEntry> => {
  const { standaloneId, standaloneNum, folderKey, audio, signal } = args;

  const normalizedStandaloneId = normalizeStandaloneId(standaloneId);
  const timestamp = folderKey.split('_').slice(0, 2).join('_');

  console.log(`🔄 [standalonePredictions] Repredicting: ${audio.file_name}`);

  const repredictApiUrl = `${API_BASE_URL}/api/standalone/audio/repredict`;

  const response = await fetch(repredictApiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file_id: audio.file_id,
      file_name: audio.file_name,
      standalone_num: standaloneNum,
      folder_timestamp: timestamp
    }),
    signal
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`❌ [standalonePredictions] Repredict failed: ${response.status}`, errorText);
    throw new Error(`Repredict failed: ${response.status}`);
  }

  const result = await response.json();

  if (result.success && result.species && result.species.length > 0) {
    const nameWithoutExt = audio.file_name.replace(/\.wav$/i, '');
    const batIdMatch = nameWithoutExt.match(/^bat_(\d+)$/i);
    const batNumber = batIdMatch ? batIdMatch[1] : nameWithoutExt;

    console.log(`💾 [standalonePredictions] Saving repredict to Firebase: ${normalizedStandaloneId}/${folderKey}/${batNumber}`);

    try {
      await saveStandalonePrediction(
        normalizedStandaloneId,
        batNumber,
        result.species[0].species,
        result.species[0].confidence,
        new Date().toISOString(),
        result.call_parameters?.peak_freq || '',
        result.species,
        folderKey
      );
      await createStandaloneFolderKey(normalizedStandaloneId, folderKey);
      console.log(`✅ [standalonePredictions] Saved repredict for ${audio.file_name}`);
    } catch (err) {
      console.error('[standalonePredictions] Firebase save error (repredict):', err);
    }
  }

  return {
    file_id: audio.file_id,
    file_name: audio.file_name,
    size: audio.size,
    species: result.species || [],
    predicted_species:
      result.success && result.species && result.species.length > 0
        ? result.species[0].species
        : 'Error',
    confidence:
      result.success && result.species && result.species.length > 0
        ? result.species[0].confidence
        : 0,
    processing: false,
    from_cache: false,
    needs_prediction: false,
    error: result.success ? undefined : result.message || 'Repredict failed'
  };
};
