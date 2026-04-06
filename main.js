import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

// ==========================================
// DOM Elements
// ==========================================
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const selectBtn = document.getElementById('select-btn');
const uploadSection = document.getElementById('upload-section');
const fileInfoSection = document.getElementById('file-info-section');
const convertSection = document.getElementById('convert-section');
const progressSection = document.getElementById('progress-section');
const downloadSection = document.getElementById('download-section');
const fileName = document.getElementById('file-name');
const fileSize = document.getElementById('file-size');
const resetBtn = document.getElementById('reset-btn');
const convertBtn = document.getElementById('convert-btn');
const progressStatus = document.getElementById('progress-status');
const progressPercent = document.getElementById('progress-percent');
const progressFill = document.getElementById('progress-fill');
const downloadBtn = document.getElementById('download-btn');
const downloadFilename = document.getElementById('download-filename');
const downloadSize = document.getElementById('download-size');
const anotherBtn = document.getElementById('another-btn');
const formatOptions = document.querySelectorAll('.format-option');

// ==========================================
// State
// ==========================================
let selectedFile = null;
let outputFormat = 'mp3';
let downloadUrl = null;
let ffmpegLoaded = false;
let hasAudioStream = false;

const ffmpeg = new FFmpeg();

// ==========================================
// Utility
// ==========================================
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function getOutputFilename(inputName, format) {
  const nameWithoutExt = inputName.replace(/\.[^/.]+$/, '');
  return nameWithoutExt + '.' + format;
}

// ==========================================
// File Selection
// ==========================================
selectBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.click();
});

dropzone.addEventListener('click', (e) => {
  if (e.target !== selectBtn) fileInput.click();
});

fileInput.addEventListener('change', (e) => {
  if (e.target.files.length > 0) handleFile(e.target.files[0]);
});

// Drag & Drop
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('drag-over');
});

dropzone.addEventListener('dragleave', () => {
  dropzone.classList.remove('drag-over');
});

dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  if (e.dataTransfer.files.length > 0) handleFile(e.dataTransfer.files[0]);
});

function handleFile(file) {
  selectedFile = file;
  fileName.textContent = file.name;
  fileSize.textContent = formatBytes(file.size);

  uploadSection.classList.add('hidden');
  fileInfoSection.classList.remove('hidden');
  convertSection.classList.remove('hidden');
  progressSection.classList.add('hidden');
  downloadSection.classList.add('hidden');
}

// Reset
resetBtn.addEventListener('click', resetAll);
anotherBtn.addEventListener('click', resetAll);

function resetAll() {
  selectedFile = null;
  hasAudioStream = false;
  if (downloadUrl) {
    URL.revokeObjectURL(downloadUrl);
    downloadUrl = null;
  }
  fileInput.value = '';
  uploadSection.classList.remove('hidden');
  fileInfoSection.classList.add('hidden');
  convertSection.classList.add('hidden');
  progressSection.classList.add('hidden');
  downloadSection.classList.add('hidden');
  // Reset progress bar style
  progressFill.style.background = '';
}

// ==========================================
// Format Selection
// ==========================================
formatOptions.forEach(option => {
  option.addEventListener('click', () => {
    formatOptions.forEach(o => o.classList.remove('active'));
    option.classList.add('active');
    outputFormat = option.querySelector('input').value;
  });
});

// ==========================================
// FFmpeg Loading
// ==========================================
async function loadFFmpeg() {
  if (ffmpegLoaded) return;

  updateProgress('FFmpegエンジンを読み込み中...', 5);

  // Collect ffmpeg logs for audio stream detection
  ffmpeg.on('log', ({ message }) => {
    console.log('[ffmpeg]', message);
    // Detect audio stream in the input file
    if (message.indexOf('Audio:') >= 0) {
      hasAudioStream = true;
    }
  });

  ffmpeg.on('progress', ({ progress }) => {
    if (progress > 0) {
      const percent = Math.min(Math.round(progress * 70) + 20, 90);
      updateProgress('変換中...', percent);
    }
  });

  // Load FFmpeg core from CDN (single-threaded, no SharedArrayBuffer needed)
  await ffmpeg.load({
    coreURL: 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.js',
    wasmURL: 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.wasm',
  });

  ffmpegLoaded = true;
}

// ==========================================
// Conversion
// ==========================================
convertBtn.addEventListener('click', startConversion);

async function startConversion() {
  if (!selectedFile) return;

  // Disable button to prevent double-click
  convertBtn.disabled = true;
  convertSection.classList.add('hidden');
  progressSection.classList.remove('hidden');
  progressFill.style.background = '';
  hasAudioStream = false;

  try {
    // Step 1: Load FFmpeg if needed
    await loadFFmpeg();

    // Step 2: Write input file to FFmpeg virtual filesystem
    updateProgress('ファイルを読み込み中...', 10);
    const inputExt = selectedFile.name.substring(selectedFile.name.lastIndexOf('.'));
    const inputName = 'input' + inputExt;
    const outputName = 'output.' + outputFormat;

    await ffmpeg.writeFile(inputName, await fetchFile(selectedFile));

    // Step 3: Probe the file first to check for audio streams
    updateProgress('ファイルを解析中...', 15);
    hasAudioStream = false;

    // Run a quick probe by trying to get file info
    try {
      await ffmpeg.exec(['-i', inputName, '-hide_banner']);
    } catch (e) {
      // ffmpeg -i without output always "fails", but logs will have stream info
      // This is expected behavior
    }

    // Check if audio was detected in logs
    if (!hasAudioStream) {
      // Try alternative detection: attempt extraction and check result
      // Some formats may not log "Audio:" in the expected way
      // We'll still try the conversion and handle the error
      console.log('Audio stream not detected in logs, will attempt conversion anyway...');
    }

    // Step 4: Run the actual conversion
    updateProgress('音声を抽出中...', 20);

    let exitCode;
    if (outputFormat === 'mp3') {
      exitCode = await ffmpeg.exec([
        '-i', inputName,
        '-vn',                // Remove video
        '-acodec', 'libmp3lame',
        '-ab', '128k',
        '-ar', '44100',
        '-ac', '2',           // Stereo
        '-y',                 // Overwrite
        outputName
      ]);
    } else {
      exitCode = await ffmpeg.exec([
        '-i', inputName,
        '-vn',
        '-acodec', 'pcm_s16le',
        '-ar', '44100',
        '-ac', '2',
        '-y',
        outputName
      ]);
    }

    // Step 5: Check if output file was created
    updateProgress('ファイルを準備中...', 90);

    let outputData;
    try {
      outputData = await ffmpeg.readFile(outputName);
    } catch (readErr) {
      // Output file doesn't exist = conversion failed
      // Most likely: no audio stream in the input file
      throw new Error('NO_AUDIO');
    }

    // Check if output is empty or too small
    if (!outputData || outputData.length < 100) {
      throw new Error('NO_AUDIO');
    }

    // Step 6: Create download
    const mimeType = outputFormat === 'mp3' ? 'audio/mpeg' : 'audio/wav';
    const blob = new Blob([outputData.buffer], { type: mimeType });

    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(blob);

    const finalFilename = getOutputFilename(selectedFile.name, outputFormat);
    downloadFilename.textContent = finalFilename;
    downloadSize.textContent = formatBytes(blob.size);

    downloadBtn.onclick = () => {
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = finalFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };

    updateProgress('完了！', 100);

    // Cleanup virtual filesystem
    try { await ffmpeg.deleteFile(inputName); } catch (e) {}
    try { await ffmpeg.deleteFile(outputName); } catch (e) {}

    setTimeout(() => {
      progressSection.classList.add('hidden');
      downloadSection.classList.remove('hidden');
      fileInfoSection.classList.add('hidden');
    }, 600);

  } catch (err) {
    console.error('Conversion error:', err);

    let errorMsg;
    if (err.message === 'NO_AUDIO') {
      errorMsg = '❌ この動画には音声が含まれていません\n\n音声付きの動画ファイルを選択してください。\n（例: Zoom録画、画面収録+マイクONなど）';
    } else if (err.message && err.message.indexOf('SharedArrayBuffer') >= 0) {
      errorMsg = '❌ お使いのブラウザでは利用できません\n\nChrome または Edge ブラウザをお使いください。';
    } else if (err.message && err.message.indexOf('fetch') >= 0) {
      errorMsg = '❌ インターネット接続を確認してください\n\n変換エンジンのダウンロードに失敗しました。';
    } else {
      errorMsg = '❌ 変換中にエラーが発生しました\n\n別の動画ファイルで試してみてください。\nエラー詳細: ' + (err.message || '不明なエラー');
    }

    progressStatus.textContent = '';
    progressPercent.textContent = '';
    progressFill.style.width = '100%';
    progressFill.style.background = '#e74c3c';

    // Show error in progress section
    const note = document.querySelector('.progress-note');
    note.textContent = errorMsg;
    note.style.whiteSpace = 'pre-line';
    note.style.color = '#ff6b6b';
    note.style.fontSize = '14px';

    // Cleanup
    try { await ffmpeg.deleteFile('input' + selectedFile.name.substring(selectedFile.name.lastIndexOf('.'))); } catch (e) {}

    setTimeout(() => {
      progressSection.classList.add('hidden');
      convertSection.classList.remove('hidden');
      fileInfoSection.classList.remove('hidden');
      // Reset error note
      note.textContent = '※ ブラウザ内で処理しています。データは外部に送信されません。';
      note.style.color = '';
      note.style.fontSize = '';
      note.style.whiteSpace = '';
      progressFill.style.background = '';
      progressFill.style.width = '0%';
    }, 5000);
  } finally {
    convertBtn.disabled = false;
  }
}

function updateProgress(status, percent) {
  progressStatus.textContent = status;
  progressPercent.textContent = percent + '%';
  progressFill.style.width = percent + '%';
}
