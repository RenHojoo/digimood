import React, { useState, useRef } from 'react';
import { Upload, Download, Share2, Trash2, Button, ConfirmModal } from './ui';
import { exportData, shareData, readBackupFile, mergeImportedEntries, type Notify } from './data';
import { useStore, updateEntries } from './store';

type Busy = 'export' | 'share' | null;

export const DataManagementSection: React.FC<{ showMessage: Notify }> = ({ showMessage }) => {
  const entries = useStore(s => s.entries);
  const [busy, setBusy] = useState<Busy>(null);
  const [showImportConfirm, setShowImportConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const run = async (kind: Exclude<Busy, null>, action: typeof exportData) => {
    setBusy(kind);
    try {
      await action(entries, showMessage);
    } finally {
      setBusy(null);
    }
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const { entries: imported, skipped } = await readBackupFile(file);
      // A failed write has already been reported; don't announce success over it.
      if (!updateEntries(prev => mergeImportedEntries(prev, imported))) return;
      const done = `Imported ${imported.length} ${imported.length === 1 ? 'entry' : 'entries'}.`;
      if (skipped) showMessage(`${done} Skipped ${skipped} invalid ${skipped === 1 ? 'row' : 'rows'}.`, 'error');
      else showMessage(done);
    } catch (err) {
      showMessage(`Import failed: ${err instanceof Error ? err.message : 'unknown error'}`, 'error');
    }
  };

  const openFilePicker = () => {
    setShowImportConfirm(false);
    fileInputRef.current?.click();
  };

  const btn = 'data-btn flex-center gap-2 whitespace-nowrap';

  return (
    <>
      <div className="settings-section">
        <div className="flex items-center justify-between mb-2">
          <h3 className="section-title">Data Management</h3>
          <a
            href="https://renhojoo.github.io/digimood/privacy.html"
            target="_blank"
            rel="noopener noreferrer"
            className="settings-reset-button"
          >
            Privacy Policy
          </a>
        </div>
        <div className="flex flex-col gap-2">
          <div className="data-btn-container flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => run('export', exportData)} disabled={busy !== null} className={`${btn} flex-1 min-w-0`}>
              <Download size={16} />
              {busy === 'export' ? 'Exporting...' : 'Export Data'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => run('share', shareData)} disabled={busy !== null} className={`${btn} flex-1 min-w-0`}>
              <Share2 size={16} />
              {busy === 'share' ? 'Sharing...' : 'Upload Data'}
            </Button>
          </div>
          <div className="data-btn-container">
            <Button variant="secondary" size="sm" onClick={() => setShowImportConfirm(true)} className={`${btn} w-full`}>
              <Upload size={16} />
              Import Data
            </Button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.txt,application/json,text/plain"
            onChange={handleFileSelect}
            className="hidden"
          />
        </div>
      </div>

      <div className="settings-section data-btn-container">
        <Button variant="primary" size="sm" onClick={() => setShowDeleteConfirm(true)} className={`${btn} w-full`}>
          <Trash2 size={16} />
          Delete Data
        </Button>
      </div>

      <ConfirmModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        icon="⚠️"
        title="Delete All Data?"
        description="All your entries will be permanently deleted from this device. This action cannot be undone (make sure to export a backup)!"
        confirmLabel="Delete All"
        onConfirm={() => {
          updateEntries(() => []);
          setShowDeleteConfirm(false);
          showMessage('All entries deleted.');
        }}
      />

      <ConfirmModal
        isOpen={showImportConfirm}
        onClose={() => setShowImportConfirm(false)}
        icon="📁"
        title="Import .JSON File?"
        description="Choose a .json (or legacy .txt) backup file to upload to this device. Entries with the same date will be replaced. This action cannot be undone."
        confirmLabel="Select File"
        onConfirm={openFilePicker}
      />
    </>
  );
};
