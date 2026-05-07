import React, { useRef } from 'react';
import { Upload, FileText, AlertCircle } from 'lucide-react';

interface FileUploadProps {
  onFileLoaded: (content: string | ArrayBuffer, fileName: string) => void;
  disabled: boolean;
}

export const FileUpload: React.FC<FileUploadProps> = ({ onFileLoaded, disabled }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processFile(file);
    // Reset target value so the same file can be uploaded again if needed
    e.target.value = '';
  };

  const processFile = (file: File) => {
    if (!file || !(file instanceof Blob)) {
      console.error('Invalid file encountered:', file);
      return;
    }

    const isBinary = file.name.toLowerCase().endsWith('.dwg');
    const reader = new FileReader();

    reader.onabort = () => console.log('File reading aborted');
    reader.onerror = () => console.error('FileReader error');
    reader.onload = (event) => {
      const result = event.target?.result;
      if (result) {
        onFileLoaded(result, file.name);
      }
    };

    try {
      if (isBinary) {
        reader.readAsArrayBuffer(file);
      } else {
        reader.readAsText(file);
      }
    } catch (err) {
      console.error('FileReader exception:', err);
    }
  };

  return (
    <div className="w-full">
      <div 
        className={`border-2 border-dashed border-slate-300 rounded-xl p-8 flex flex-col items-center justify-center bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
        onClick={() => fileInputRef.current?.click()}
      >
        <div className="bg-blue-100 p-4 rounded-full mb-4">
          <Upload className="w-8 h-8 text-blue-600" />
        </div>
        <h3 className="text-lg font-semibold text-slate-800 mb-1">Upload AutoCAD File</h3>
        <p className="text-slate-500 text-sm text-center mb-4">
          Supports .dxf (text) and .dwg (binary) formats. 
        </p>
        <button className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition">
          Browse Files
        </button>
        <input 
          type="file" 
          ref={fileInputRef} 
          accept=".dxf,.dwg" 
          className="hidden" 
          onChange={handleFileChange}
        />
      </div>
      <div className="mt-2 flex items-start gap-2 text-xs text-amber-600 bg-amber-50 p-2 rounded">
        <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
        <p>Ensure plots are closed polylines. For DWG files, browser-side parsing is experimental; DXF is recommended for 100% accuracy.</p>
      </div>
    </div>
  );
};
