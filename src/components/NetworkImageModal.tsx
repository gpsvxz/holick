import React, { useEffect, useState } from 'react';
import {
  Download,
  Wifi,
  WifiOff,
  Signal,
  ImageOff,
  Sparkles,
  Minimize2,
  Maximize2,
  Check,
  X,
  HardDrive,
  BookOpen,
} from 'lucide-react';
import { useImageCache } from '../context/ImageCacheContext';
import { ImageLoadMode, ImageQualityMode } from '../utils/networkPrefs';

interface NetworkImageModalProps {
  totalCatalogImages: number;
  onStartDownloadAll?: (quality: ImageQualityMode) => void;
  onOpenGuide?: () => void;
}

function formatEstimatedMB(count: number, kbPerImage: number): string {
  const safeCount = Math.max(count, 100);
  const mb = (safeCount * kbPerImage) / 1024;
  if (mb < 1) return `${Math.round(mb * 1024)} KB`;
  if (mb < 10) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
}

export const NetworkImageModal: React.FC<NetworkImageModalProps> = ({
  totalCatalogImages,
  onStartDownloadAll,
  onOpenGuide,
}) => {
  const {
    connectionInfo,
    imageLoadMode,
    imageQuality,
    isImageGateActive,
    hasBundledImages,
    bundledCount,
    networkModalOpen,
    closeNetworkModal,
    applyImagePreferences,
  } = useImageCache();

  const recommendedQuality: ImageQualityMode =
    hasBundledImages
      ? 'compressed'
      : connectionInfo.status === 'unmetered'
        ? 'full'
        : 'compressed';

  const [selectedMode, setSelectedMode] = useState<ImageLoadMode>(imageLoadMode);
  const [selectedQuality, setSelectedQuality] = useState<ImageQualityMode>(
    isImageGateActive ? recommendedQuality : imageQuality
  );

  useEffect(() => {
    if (networkModalOpen) {
      setSelectedMode(isImageGateActive ? 'stream' : imageLoadMode);
      setSelectedQuality(isImageGateActive ? recommendedQuality : imageQuality);
    }
  }, [networkModalOpen, isImageGateActive, imageLoadMode, imageQuality, recommendedQuality]);

  if (!networkModalOpen) return null;

  const canDismiss = !isImageGateActive;
  const imageCount = totalCatalogImages > 0 ? totalCatalogImages : 1500;
  const estFullAll = formatEstimatedMB(imageCount, 125);
  const estCompressedAll = formatEstimatedMB(imageCount, 9);

  const handleConfirm = () => {
    applyImagePreferences(selectedMode, selectedQuality);
    if (selectedMode === 'download-all' && onStartDownloadAll) {
      onStartDownloadAll(selectedQuality);
    }
  };

  const handleOpenGuideFromModal = () => {
    if (isImageGateActive) {
      applyImagePreferences(selectedMode, selectedQuality);
      if (selectedMode === 'download-all' && onStartDownloadAll) {
        onStartDownloadAll(selectedQuality);
      }
    } else {
      closeNetworkModal();
    }
    onOpenGuide?.();
  };

  const statusBadge =
    connectionInfo.status === 'metered'
      ? {
          icon: Signal,
          cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
          title: isImageGateActive
            ? 'Welcome to Holick — Data Saver Setup'
            : 'Mobile Data / Metered Connection Detected',
        }
      : connectionInfo.status === 'unknown'
        ? {
            icon: WifiOff,
            cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30',
            title: isImageGateActive
              ? 'Welcome to Holick — Data Saver Setup'
              : 'Connection Type Not Detected',
          }
        : {
            icon: Wifi,
            cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
            title: isImageGateActive
              ? 'Welcome to Holick — Data Saver Setup'
              : 'Image Loading & Data Preferences',
          };

  const StatusIcon = statusBadge.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="network-image-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 pt-5 pb-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold tracking-wide ${statusBadge.cls}`}
            >
              <StatusIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{connectionInfo.label}</span>
            </div>
            <h2
              id="network-image-modal-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug"
            >
              {statusBadge.title}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {isImageGateActive
                ? 'Card images are paused right now to protect your bandwidth and speed up loading. Choose how Holick should load card artwork.'
                : connectionInfo.detail}
            </p>
          </div>
          {canDismiss && (
            <button
              type="button"
              onClick={closeNetworkModal}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              aria-label="Close image preferences"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[72vh] overflow-y-auto">
          {/* Welcome Intro Block */}
          <div className="rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Welcome to Holick
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Your fanmade Hololive OCG price index, live IDR converter, multi-folder portfolio tracker,
                and Indonesian community WTS/WTB trade hub. Pick your Data Saver option below to get started.
              </p>
            </div>
            {onOpenGuide && (
              <button
                type="button"
                onClick={handleOpenGuideFromModal}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-300 dark:border-sky-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100/70 dark:hover:bg-sky-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>How to Use</span>
              </button>
            )}
          </div>

          {/* Step 1: Loading Mode */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                1. Image Loading Mode
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {imageCount.toLocaleString()} cards in index
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {/* Option 1: Download All */}
              <button
                type="button"
                onClick={() => setSelectedMode('download-all')}
                className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 ${
                  selectedMode === 'download-all'
                    ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <div
                  className={`mt-0.5 p-2 rounded-lg shrink-0 ${
                    selectedMode === 'download-all'
                      ? 'bg-sky-500 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Download className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      1. Download all images
                    </span>
                    {selectedMode === 'download-all' && (
                      <Check className="w-4 h-4 text-sky-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Caches all card artwork to your browser right away for instant browsing and offline use.
                  </p>
                </div>
              </button>

              {/* Option 2: Stream Images */}
              <button
                type="button"
                onClick={() => setSelectedMode('stream')}
                className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 ${
                  selectedMode === 'stream'
                    ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <div
                  className={`mt-0.5 p-2 rounded-lg shrink-0 ${
                    selectedMode === 'stream'
                      ? 'bg-sky-500 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      2. Stream images
                    </span>
                    {selectedMode === 'stream' && (
                      <Check className="w-4 h-4 text-sky-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Loads only visible cards as you scroll — fast initial startup with low data usage.
                  </p>
                </div>
              </button>

              {/* Option 3: No Images */}
              <button
                type="button"
                onClick={() => setSelectedMode('none')}
                className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 ${
                  selectedMode === 'none'
                    ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <div
                  className={`mt-0.5 p-2 rounded-lg shrink-0 ${
                    selectedMode === 'none'
                      ? 'bg-sky-500 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <ImageOff className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      3. No images at all
                    </span>
                    {selectedMode === 'none' && (
                      <Check className="w-4 h-4 text-sky-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Zero image traffic — fastest possible speed. You can still tap any single card to load its art.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Step 2: Quality Choice (only shown when images will be loaded) */}
          {selectedMode !== 'none' && (
            <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between pt-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  2. Image Resolution
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {hasBundledImages
                    ? `${bundledCount.toLocaleString()} compressed imgs built into APK`
                    : 'Server-side WebP compression'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Full Scale */}
                <button
                  type="button"
                  onClick={() => setSelectedQuality('full')}
                  className={`text-left p-3.5 rounded-xl border transition-all flex flex-col gap-1.5 ${
                    selectedQuality === 'full'
                      ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <Maximize2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                      High Resolution (HD)
                    </span>
                    {selectedQuality === 'full' && (
                      <Check className="w-4 h-4 text-sky-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {hasBundledImages
                      ? 'Full original resolution (~125 KB/card). Install HD in Settings for offline high-res, with built-in compressed fallback.'
                      : 'Original crisp card resolution (~125 KB/card).'}
                  </p>
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums mt-auto pt-1">
                    {selectedMode === 'download-all'
                      ? `Est. HD pack: ~${estFullAll}`
                      : 'Best on Wi-Fi'}
                  </span>
                </button>

                {/* Max Compressed */}
                <button
                  type="button"
                  onClick={() => setSelectedQuality('compressed')}
                  className={`text-left p-3.5 rounded-xl border transition-all flex flex-col gap-1.5 ${
                    selectedQuality === 'compressed'
                      ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/40'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <Minimize2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      {hasBundledImages ? 'APK Built-in Compressed' : 'Compressed (Max)'}
                    </span>
                    {selectedQuality === 'compressed' && (
                      <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {hasBundledImages
                      ? 'Stored inside the APK binary (~7–11 KB/card). Works 100% offline and stays intact even after Clear Storage or Cache.'
                      : 'Ultra-compressed WebP (~6–12 KB/card, up to ~90% smaller).'}
                  </p>
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-auto pt-1">
                    {hasBundledImages
                      ? 'Default · Zero data used'
                      : selectedMode === 'download-all'
                        ? `Est. full cache: ~${estCompressedAll}`
                        : 'Recommended for mobile data'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Cookie Notice */}
          <div className="flex items-start gap-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
            <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
            <span>
              Your choice is saved in a browser cookie so you will not be asked again on future visits. You can change it anytime from the top bar or Settings menu.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-end gap-2.5">
          {canDismiss && (
            <button
              type="button"
              onClick={closeNetworkModal}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleConfirm}
            className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-sky-600 hover:bg-sky-500 text-white shadow-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>
              {selectedMode === 'download-all'
                ? `Save & Download (${selectedQuality === 'compressed' ? 'Compressed' : 'Full'})`
                : selectedMode === 'none'
                  ? 'Save — No Images'
                  : `Save & Stream (${selectedQuality === 'compressed' ? 'Compressed' : 'Full'})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
