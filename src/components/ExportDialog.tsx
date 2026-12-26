import { useRef, useState } from 'react';
import { triggerBlobDownload } from '../engine/storage';

export interface ExportedFile {
  fileName: string;
  text: string;
}

/**
 * Shows the exported text. Some browsers and sandboxed preview frames block
 * downloads without reporting an error, so copying must always be possible.
 */
export function ExportDialog({ file, onClose }: { file: ExportedFile; onClose: () => void }) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(file.text);
      setStatus('Copied.');
    } catch {
      textRef.current?.select();
      setStatus(
        document.execCommand('copy') ? 'Copied.' : 'Copy was blocked. The text is selected, so copy it manually.'
      );
    }
  };

  const button = 'px-3 py-2 text-xs font-semibold rounded-md cursor-pointer';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="flex w-full max-w-2xl flex-col gap-3 rounded-lg border border-white/10 bg-[#151A23] p-4 text-slate-200">
        <div className="text-sm font-semibold break-all">{file.fileName}</div>
        <p className="text-xs text-slate-400">
          If no file was downloaded, press Copy, paste into a plain text editor and save it under the name above.
        </p>
        <textarea
          ref={textRef}
          readOnly
          value={file.text}
          className="h-64 w-full rounded-md border border-white/10 bg-[#0E1116] p-2 font-mono text-xs"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button className={`${button} bg-[#E5A93C] text-[#0E1116]`} onClick={copy}>
            Copy
          </button>
          <button
            className={`${button} bg-[#232C3D]`}
            onClick={() =>
              triggerBlobDownload(new Blob([file.text], { type: 'text/plain;charset=utf-8' }), file.fileName)
            }
          >
            Download again
          </button>
          <button className={`${button} bg-[#232C3D]`} onClick={onClose}>
            Close
          </button>
          <span className="text-xs text-slate-400">{status}</span>
        </div>
      </div>
    </div>
  );
}
