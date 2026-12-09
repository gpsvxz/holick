import { useEffect, useState } from 'react';
import {
  Check,
  Folder,
  FolderPlus,
  Layers,
  Minus,
  Plus,
  Tag,
  X,
} from 'lucide-react';
import {
  DEFAULT_FOLDER_ID,
  SOLD_FOLDER_ID,
  type CardVariant,
  type PortfolioFolder,
  type PortfolioItem,
} from '../types';
import { formatFolderPath } from '../utils/folderTree';
import { CardImage } from './CardImage';

interface PortfolioMoveModalProps {
  item: PortfolioItem | null;
  variant: CardVariant | null;
  folders: PortfolioFolder[];
  folderCounts: Map<string, number>;
  preferredLang: 'jp' | 'en';
  onClose: () => void;
  onMove: (itemId: string, targetFolderId: string, moveQuantity: number) => void;
  onCreateFolderAndMove: (
    itemId: string,
    folderName: string,
    isPile: boolean,
    moveQuantity: number
  ) => void;
}

export function PortfolioMoveModal({
  item,
  variant,
  folders,
  folderCounts,
  preferredLang,
  onClose,
  onMove,
  onCreateFolderAndMove,
}: PortfolioMoveModalProps) {
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [moveQty, setMoveQty] = useState<number>(1);
  const [creatingNew, setCreatingNew] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIsPile, setNewFolderIsPile] = useState(true);

  useEffect(() => {
    if (!item) return;
    setMoveQty(item.quantity);
    setCreatingNew(false);
    setNewFolderName('');
    setNewFolderIsPile(true);
    const firstOther = folders.find((f) => f.id !== item.folderId);
    setTargetFolderId(firstOther?.id || '');
  }, [item, folders]);

  if (!item || !variant) return null;

  const currentFolder = folders.find((f) => f.id === item.folderId);
  const destinationFolders = folders.filter((f) => f.id !== item.folderId);

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const safeQty = Math.max(1, Math.min(item.quantity, moveQty));
    if (creatingNew) {
      if (!newFolderName.trim()) return;
      onCreateFolderAndMove(item.id, newFolderName.trim(), newFolderIsPile, safeQty);
      onClose();
      return;
    }
    if (!targetFolderId || targetFolderId === item.folderId) return;
    onMove(item.id, targetFolderId, safeQty);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="move-card-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <h2
            id="move-card-modal-title"
            className="font-display text-sm font-bold text-slate-950 dark:text-white"
          >
            Move Card to Folder
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close move modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          {/* Card Preview */}
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
            <CardImage
              variant={variant}
              preferredLang={item.edition === 'EN' ? 'en' : preferredLang}
              compact
              className="h-14 w-10 rounded-xs shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-950 dark:text-white truncate">
                {variant.nameEn}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {variant.cardNumber} · {variant.rarity} · {item.edition} · ×{item.quantity} owned
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Currently in{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {currentFolder?.name || 'Unfoldered'}
                </span>
              </div>
            </div>
          </div>

          {/* Quantity Picker (when stack has multiple copies) */}
          {item.quantity > 1 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Copies to move
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {moveQty} of {item.quantity}
                  {moveQty < item.quantity ? ` (${item.quantity - moveQty} stays here)` : ' (all)'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMoveQty((q) => Math.max(1, q - 1))}
                  aria-label="Decrease copies to move"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-10 text-center font-mono text-sm font-bold tabular-nums text-slate-950 dark:text-white">
                  {moveQty}
                </span>
                <button
                  type="button"
                  onClick={() => setMoveQty((q) => Math.min(item.quantity, q + 1))}
                  aria-label="Increase copies to move"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMoveQty(1)}
                    className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold cursor-pointer ${
                      moveQty === 1
                        ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    1
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveQty(item.quantity)}
                    className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold cursor-pointer ${
                      moveQty === item.quantity
                        ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    All ({item.quantity})
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Destination Folder Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Destination Folder
              </span>
              <button
                type="button"
                onClick={() => setCreatingNew((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>{creatingNew ? 'Choose Existing' : 'New Folder'}</span>
              </button>
            </div>

            {creatingNew ? (
              <div className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <input
                  type="text"
                  autoFocus
                  maxLength={60}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="New folder name (e.g. Trade Binder, Suisei Deck)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                />
                <div className="grid grid-cols-2 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setNewFolderIsPile(true)}
                    className={`rounded-md py-1.5 font-semibold cursor-pointer ${
                      newFolderIsPile
                        ? 'bg-white dark:bg-slate-700 text-slate-950 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Pile of Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewFolderIsPile(false)}
                    className={`rounded-md py-1.5 font-semibold cursor-pointer ${
                      !newFolderIsPile
                        ? 'bg-white dark:bg-slate-700 text-slate-950 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Deck Mode
                  </button>
                </div>
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {destinationFolders.map((folder) => {
                  const isSelected = targetFolderId === folder.id;
                  const isUnfoldered = folder.id === DEFAULT_FOLDER_ID;
                  const isSold = folder.id === SOLD_FOLDER_ID;
                  const count = folderCounts.get(folder.id) ?? 0;
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => setTargetFolderId(folder.id)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                        isUnfoldered
                          ? isSelected
                            ? 'border-l-4 border-l-amber-500 bg-amber-100/80 dark:bg-amber-500/20 text-slate-950 dark:text-white'
                            : 'border-l-4 border-l-amber-500/80 bg-amber-50/70 dark:bg-amber-500/10 text-amber-950 dark:text-amber-100 hover:bg-amber-100/70 dark:hover:bg-amber-500/15'
                          : isSold
                            ? isSelected
                              ? 'border-l-4 border-l-emerald-500 bg-emerald-100/80 dark:bg-emerald-500/20 text-slate-950 dark:text-white'
                              : 'border-l-4 border-l-emerald-500/80 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-950 dark:text-emerald-100 hover:bg-emerald-100/70 dark:hover:bg-emerald-500/15'
                            : isSelected
                              ? 'bg-sky-50 dark:bg-sky-500/10 text-slate-950 dark:text-white'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isSold ? (
                          <Tag className="h-4 w-4 shrink-0 text-emerald-500" />
                        ) : folder.isPile ? (
                          <Layers className="h-4 w-4 shrink-0 text-amber-500" />
                        ) : (
                          <Folder className="h-4 w-4 shrink-0 text-sky-500" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold truncate">{formatFolderPath(folders, folder.id)}</span>
                            {isUnfoldered && (
                              <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300 shrink-0">
                                Default
                              </span>
                            )}
                            {isSold && (
                              <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300 shrink-0">
                                Sold
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {count} {isSold ? 'sold' : 'cards'} · {folder.isPile ? 'Pile' : 'Deck'}
                          </div>
                        </div>
                      </div>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-sky-500" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingNew ? !newFolderName.trim() : !targetFolderId}
              className="rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {creatingNew
                ? `Create & Move (${moveQty}×)`
                : `Move ${moveQty > 1 ? `${moveQty}× ` : ''}Card`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
