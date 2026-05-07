import React from 'react';
import { ExtractedPlotData } from '../types';
import { Download, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';

interface ResultsTableProps {
  data: ExtractedPlotData[];
}

export const ResultsTable: React.FC<ResultsTableProps> = ({ data }) => {
  
  const handleDownloadJson = () => {
    const jsonString = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "extracted_plots.json";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadExcel = () => {
    // Prepare data for Excel
    const sheetData = data.map(item => ({
      "Plot Number": item.plot_number,
      "Activity": item.activity,
      "Area (sqm)": item.area,
      "Meter Found": item.hasMeter ? "Yes" : "No"
    }));

    // Create workbook and worksheet
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sheetData);

    // Set column widths
    const wscols = [
      { wch: 15 }, // Plot Number
      { wch: 30 }, // Activity
      { wch: 15 }, // Area
      { wch: 15 }, // Meter Found
    ];
    ws['!cols'] = wscols;

    // Append sheet and save
    XLSX.utils.book_append_sheet(wb, ws, "Cadastral Data");
    XLSX.writeFile(wb, "Cadastral_Report.xlsx");
  };

  if (data.length === 0) {
    return (
      <div className="mt-8 bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center text-slate-500">
        No matching plots found.
      </div>
    );
  }

  const getBadgeStyle = (activity: string) => {
    const act = activity.toLowerCase();
    if (act.includes('res')) return 'bg-blue-100 text-blue-800';
    if (act.includes('com')) return 'bg-red-100 text-red-800';
    if (act.includes('school') || act.includes('educ')) return 'bg-yellow-100 text-yellow-800';
    if (act.includes('mosque') || act.includes('masjid') || act.includes('green') || act.includes('park')) return 'bg-green-100 text-green-800';
    if (act.includes('health') || act.includes('hosp') || act.includes('clinic')) return 'bg-pink-100 text-pink-800';
    if (act.includes('mowe') || act.includes('stp') || act.includes('util') || act.includes('sewage')) return 'bg-purple-100 text-purple-800';
    return 'bg-slate-100 text-slate-600';
  };

  return (
    <div className="mt-8 bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="flex justify-between items-center p-6 border-b border-slate-100">
        <h3 className="text-lg font-bold text-slate-800">Extraction Results</h3>
        <div className="flex gap-2">
          <button 
            onClick={handleDownloadExcel}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-white bg-green-600 hover:bg-green-700 transition-colors shadow-sm"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Download Excel
          </button>
          <button 
            onClick={handleDownloadJson}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 transition-colors"
          >
            <Download className="w-4 h-4" />
            JSON
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600 font-medium border-b border-slate-100">
            <tr>
              <th className="p-4">Plot Number</th>
              <th className="p-4">Activity / Land Use</th>
              <th className="p-4">Meter Status</th>
              <th className="p-4 text-right">Area (m²)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((row, idx) => (
              <tr key={idx} className="hover:bg-slate-50 transition-colors">
                <td className="p-4 font-medium text-slate-900">{row.plot_number || <span className="text-slate-400 italic">Missing</span>}</td>
                <td className="p-4">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getBadgeStyle(row.activity)}`}>
                    {row.activity}
                  </span>
                </td>
                <td className="p-4">
                  {row.hasMeter ? (
                    <div className="flex items-center gap-1.5 text-green-600 font-bold text-[10px] uppercase tracking-wider">
                      <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
                      Meter Found
                    </div>
                  ) : (
                    <div className="text-slate-300 font-bold text-[10px] uppercase tracking-wider">
                      No Meter
                    </div>
                  )}
                </td>
                <td className="p-4 text-right font-mono text-slate-600">{row.area.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};