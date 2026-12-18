import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import {
  Archive,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpRight,
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Copy,
  File,
  FileText,
  Eye,
  Folder,
  FolderKanban,
  Info,
  KeyRound,
  LayoutDashboard,
  Laptop,
  LogOut,
  Maximize2,
  Menu,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  UsersRound,
  X,
} from "lucide-react";
import Login from "./Login";
import DevicesPage from "./DevicesPage";
import { reportCommentReactions } from "./comment-reactions.js";
import "./styles.css";

function formatInputDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const today = formatInputDate(new Date());

function getPersonAssignedProjects(person) {
  return person.isProjectManager
    ? person.projectManagerProjects || []
    : person.employeeProjects || [];
}

function getPersonProjectIds(person) {
  const projectIds = getPersonAssignedProjects(person).map((project) => String(project.id));
  if (!person.isProjectManager && !projectIds.length && person.projectId) projectIds.push(String(person.projectId));
  return projectIds;
}

function getAssignmentProjectOptions(projects, assignedProjects = []) {
  return [
    ...projects.map((project) => ({ ...project, active: true })),
    ...assignedProjects
      .filter((assigned) => !projects.some((project) => String(project.id) === String(assigned.id)))
      .map((assigned) => ({ ...assigned, active: false })),
  ];
}

function ProjectAssignmentPicker({ options, selectedProjectIds, onChange, active = true }) {
  const activeProjectIds = options.filter((project) => project.active !== false).map((project) => String(project.id));
  const allActiveSelected = activeProjectIds.length > 0
    && activeProjectIds.every((projectId) => selectedProjectIds.includes(projectId));
  const toggleAll = () => {
    if (allActiveSelected) {
      onChange(selectedProjectIds.filter((projectId) => !activeProjectIds.includes(projectId)));
    } else {
      onChange([...new Set([...selectedProjectIds, ...activeProjectIds])]);
    }
  };
  const clearAll = () => onChange([]);

  useEffect(() => {
    if (!active) return undefined;
    const handleProjectSelectionShortcut = (event) => {
      const selectAllShortcut = (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === "a";
      const clearShortcut = event.key === "Escape"
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && !event.shiftKey;
      if (!selectAllShortcut && !clearShortcut) return;
      const target = event.target;
      if (target instanceof HTMLElement
        && (target.isContentEditable || target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [role="textbox"]'))) {
        return;
      }
      event.preventDefault();
      if (clearShortcut) clearAll();
      else toggleAll();
    };

    window.addEventListener("keydown", handleProjectSelectionShortcut);
    return () => window.removeEventListener("keydown", handleProjectSelectionShortcut);
  }, [active, allActiveSelected, activeProjectIds.join(","), onChange, selectedProjectIds]);

  return <>
    <div className="project-assignment-selection-toolbar">
      <span>{selectedProjectIds.length} selected</span>
      <span className="selection-shortcut-hint">Ctrl+A / ⌘A selects all · Esc clears</span>
      <button
        type="button"
        className="button button-secondary"
        disabled={!activeProjectIds.length && !selectedProjectIds.length}
        title="Double-click to clear project selections"
        onClick={toggleAll}
        onDoubleClick={(event) => {
          event.preventDefault();
          clearAll();
        }}
      >{allActiveSelected ? "Deselect all" : `Select all ${activeProjectIds.length}`}</button>
      <button type="button" className="button button-secondary" disabled={!selectedProjectIds.length} onClick={clearAll}>Clear</button>
    </div>
    {options.length ? <div className="manager-project-options">
      {options.map((project) => {
        const projectId = String(project.id);
        const selected = selectedProjectIds.includes(projectId);
        const projectActive = project.active !== false;
        return <label className={`manager-project-option ${!projectActive ? "manager-project-option-disabled" : ""}`} key={projectId}>
          <input
            type="checkbox"
            checked={selected}
            disabled={!projectActive && !selected}
            onChange={(event) => onChange(event.target.checked
              ? [...new Set([...selectedProjectIds, projectId])]
              : selectedProjectIds.filter((id) => id !== projectId))}
            onDoubleClick={(event) => {
              event.preventDefault();
              clearAll();
            }}
          />
          <span>{project.name}{!projectActive ? " (inactive)" : ""}</span>
        </label>;
      })}
    </div> : <span className="field-hint">There are no active projects.</span>}
  </>;
}

function formatDate(value) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${value}T12:00:00`));
}

function parseReportDate(value) {
  if (typeof value !== "string") return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

function getDailyReportTrend(reports, dateFrom, dateTo, historyReports = reports) {
  const reportDates = historyReports.map((report) => parseReportDate(report.date)).filter(Boolean);
  const todayDate = parseReportDate(today);
  const earliestReportDate = reportDates.reduce(
    (earliest, date) => !earliest || date < earliest ? date : earliest,
    null,
  );
  const latestReportDate = reportDates.reduce(
    (latest, date) => !latest || date > latest ? date : latest,
    null,
  );
  const requestedStart = parseReportDate(dateFrom);
  const requestedEnd = parseReportDate(dateTo);
  const start = requestedStart
    || (requestedEnd && (!earliestReportDate || earliestReportDate > requestedEnd)
      ? requestedEnd
      : earliestReportDate)
    || requestedEnd
    || todayDate;
  const end = requestedEnd || [latestReportDate, todayDate, start]
    .filter(Boolean)
    .reduce((latest, date) => date > latest ? date : latest);
  if (end < start) return { average: 0, reportCount: 0, totalDays: 0, days: [] };

  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  const totalDays = Math.floor((endUtc - startUtc) / 86400000) + 1;
  const reportCounts = new Map();
  reports.forEach((report) => {
    const reportDate = parseReportDate(report.date);
    if (!reportDate || reportDate < start || reportDate > end) return;
    reportCounts.set(report.date, (reportCounts.get(report.date) || 0) + 1);
  });
  const reportCount = [...reportCounts.values()].reduce((total, count) => total + count, 0);
  const chartStart = new Date(end);
  chartStart.setDate(chartStart.getDate() - 13);
  if (chartStart < start) chartStart.setTime(start.getTime());
  const days = [];
  for (const date = new Date(chartStart); date <= end; date.setDate(date.getDate() + 1)) {
    const dateKey = formatInputDate(date);
    days.push({ date: dateKey, count: reportCounts.get(dateKey) || 0 });
  }

  return {
    average: reportCount / totalDays,
    reportCount,
    totalDays,
    days,
  };
}

function formatDateTime(value) {
  if (!value) return "Time unavailable";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium", hour12: true }).format(new Date(value));
}

function formatTime(value) {
  if (!value) return "Time unavailable";
  return new Intl.DateTimeFormat("en-US", { timeStyle: "medium", hour12: true }).format(new Date(value));
}

async function apiRequest(url, { method = "GET", body } = {}) {
  const headers = {};
  const options = { method, credentials: "include", headers };
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);
  if (!(response.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    throw new Error("The application API is unavailable.");
  }
  const result = await response.json();
  if (!response.ok || result?.success !== true) {
    throw new Error(typeof result?.message === "string" ? result.message : "The request could not be completed.");
  }
  return result;
}

function formatUploadLimit(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

const reportFileAccept = ".bmp,.csv,.doc,.docx,.gif,.jpeg,.jpg,.pdf,.png,.rtf,.txt,.webp,.xls,.xlsx";
const previewSizeLimit = 32 * 1024 * 1024;
const imagePreviewExtensions = new Set([".bmp", ".gif", ".jpeg", ".jpg", ".png", ".webp"]);
const inlinePreviewExtensions = new Set([
  ...imagePreviewExtensions,
  ".csv",
  ".docx",
  ".pdf",
  ".rtf",
  ".txt",
  ".xlsx",
]);
const supportedReportExtensions = new Set(reportFileAccept.split(","));

function getFileExtension(fileName) {
  return fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
}

function isInlinePreviewSupported(fileName) {
  return inlinePreviewExtensions.has(getFileExtension(fileName));
}

function isImagePreview(fileName) {
  return imagePreviewExtensions.has(getFileExtension(fileName));
}

function validateReportFiles(files, maxSize) {
  if (files.length === 0) return "Choose at least one attachment.";
  if (files.some((file) => !supportedReportExtensions.has(getFileExtension(file.name)))) {
    return "Choose image, PDF, Word, Excel, CSV, or text files.";
  }
  if (files.some((file) => file.size > maxSize)) {
    return `Each file must be smaller than ${formatUploadLimit(maxSize)}.`;
  }
  return "";
}

function validateAdditionalReportFiles(files, maxSize) {
  if (files.some((file) => !supportedReportExtensions.has(getFileExtension(file.name)))) {
    return "Choose image, PDF, Word, Excel, CSV, or text files.";
  }
  if (files.some((file) => file.size > maxSize)) {
    return `Each file must be smaller than ${formatUploadLimit(maxSize)}.`;
  }
  return "";
}

function ReportFilePreview({ file, fileName, fileSizeBytes, reportId, fileId, onDownload }) {
  const [preview, setPreview] = useState({ kind: "loading" });

  useEffect(() => {
    let active = true;
    let objectUrl;
    const extension = getFileExtension(fileName);
    const remoteUrl = reportId
      ? fileId
        ? `/api/reports/${encodeURIComponent(reportId)}/files/${encodeURIComponent(fileId)}`
        : `/api/reports/${encodeURIComponent(reportId)}/file`
      : "";

    const load = async () => {
      try {
        if (imagePreviewExtensions.has(extension)) {
          objectUrl = file ? URL.createObjectURL(file) : `${remoteUrl}/preview`;
          if (active) setPreview({ kind: "image", url: objectUrl });
          return;
        }
        if (extension === ".pdf") {
          objectUrl = file ? URL.createObjectURL(file) : `${remoteUrl}/preview`;
          if (active) setPreview({ kind: "pdf", url: objectUrl });
          return;
        }
        if (!file && !remoteUrl) {
          if (active) setPreview({ kind: "notice", message: "Preview is not available for this older attachment." });
          return;
        }
        if ((file?.size ?? fileSizeBytes ?? 0) > previewSizeLimit) {
          if (active) setPreview({ kind: "notice", message: "This file is large; download it to view." });
          return;
        }

        const response = file
          ? null
          : await fetch(remoteUrl, { credentials: "include" });
        if (response && !response.ok) throw new Error("Could not load this file preview.");
        const blob = file || await response.blob();
        if (blob.size > previewSizeLimit) {
          if (active) setPreview({ kind: "notice", message: "This file is large; download it to view." });
          return;
        }
        const buffer = await blob.arrayBuffer();

        if (extension === ".docx") {
          const mammoth = await import("mammoth");
          const result = await mammoth.extractRawText({ arrayBuffer: buffer });
          if (active) setPreview({
            kind: "text",
            text: result.value.trim() || "This document contains no readable text.",
          });
          return;
        }
        if (extension === ".csv") {
          const { parseCsvPreview } = await import("./spreadsheet-preview.js");
          const text = new TextDecoder().decode(buffer).slice(0, previewSizeLimit);
          if (active) setPreview({ kind: "sheets", sheets: [{ name: fileName, rows: parseCsvPreview(text) }] });
          return;
        }
        if (extension === ".xlsx") {
          const { parseXlsxPreview } = await import("./spreadsheet-preview.js");
          const sheets = await parseXlsxPreview(buffer);
          if (active) setPreview({ kind: "sheets", sheets });
          return;
        }
        if (extension === ".txt" || extension === ".rtf") {
          const text = new TextDecoder().decode(buffer).slice(0, 100000);
          if (active) setPreview({
            kind: "text",
            text: extension === ".rtf"
              ? text.replace(/\\[a-z]+-?\d* ?|[{}]/gi, "").trim()
              : text,
          });
          return;
        }
        if (active) setPreview({
          kind: "notice",
          message: extension === ".xls"
            ? "Preview is not available for this older Excel format; download to open it."
            : "Preview is not available for this older Word format; download to open it.",
        });
      } catch {
        if (active) setPreview({ kind: "notice", message: "This file could not be previewed; try downloading it." });
      }
    };

    void load();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file, fileName, fileSizeBytes, reportId, fileId]);

  if (preview.kind === "loading") return <div className="file-preview-message">Preparing preview…</div>;
  if (preview.kind === "notice") return <div className="file-preview-message file-preview-notice">
    <span>{preview.message}</span>
    {onDownload && <button type="button" className="button button-secondary" onClick={(event) => { event.stopPropagation(); onDownload(); }}><ArrowDownToLine size={14} /> Download file</button>}
  </div>;
  if (preview.kind === "image") return <img className="file-preview-image" src={preview.url} alt={`Preview of ${fileName}`} />;
  if (preview.kind === "pdf") return <iframe className="file-preview-pdf" title={`Preview of ${fileName}`} src={preview.url} />;
  if (preview.kind === "text") return <pre className="file-preview-text">{preview.text}</pre>;
  return <div className="file-preview-sheets">
    {preview.sheets.map((sheet) => <section key={sheet.name}>
      <strong>{sheet.name}</strong>
      <div className="file-preview-table-wrap"><table className="file-preview-table"><tbody>
        {sheet.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.slice(0, 12).map((cell, cellIndex) =>
          <td key={cellIndex}>{String(cell)}</td>,
        )}</tr>)}
      </tbody></table></div>
    </section>)}
  </div>;
}

function FullscreenPreviewModal({ fileName, transitionDirection, transitionKey, closeOnOutsidePreview, onClose, onPrevious, onNext, children }) {
  const closeButtonRef = useRef(null);
  const swipeStartRef = useRef(null);

  const handlePointerDown = (event) => {
    if (event.pointerType !== "touch" || (!onPrevious && !onNext)) return;
    swipeStartRef.current = { x: event.clientX, y: event.clientY };
  };
  const handlePointerUp = (event) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || event.pointerType !== "touch") return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 50 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
    if (deltaX > 0) onPrevious?.();
    else onNext?.();
  };

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === "ArrowLeft" && onPrevious) {
        event.preventDefault();
        onPrevious();
      } else if (event.key === "ArrowRight" && onNext) {
        event.preventDefault();
        onNext();
      }
    };
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [onClose, onPrevious, onNext]);

  return createPortal(
    <div className="fullscreen-preview-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="fullscreen-preview-dialog" role="dialog" aria-modal="true" aria-label={`Full-screen preview of ${fileName}`}>
        <div className="fullscreen-preview-heading">
          <strong title={fileName}>{fileName}</strong>
          <button ref={closeButtonRef} type="button" className="icon-button" aria-label="Close full-screen preview" onClick={onClose}><X size={19} /></button>
        </div>
        <div className="fullscreen-preview-stage" onClick={(event) => {
          if (closeOnOutsidePreview && event.target === event.currentTarget) onClose();
        }} onPointerDownCapture={handlePointerDown} onPointerUpCapture={handlePointerUp} onPointerCancel={() => { swipeStartRef.current = null; }}>
          {onPrevious && <button type="button" className="fullscreen-preview-navigation fullscreen-preview-previous" aria-label="Previous file preview" onClick={onPrevious}><ChevronLeft size={24} /></button>}
          <div
            key={transitionKey}
            className={`fullscreen-preview-content ${transitionDirection > 0 ? "fullscreen-preview-content-next" : transitionDirection < 0 ? "fullscreen-preview-content-previous" : ""}`}
          >{children}</div>
          {onNext && <button type="button" className="fullscreen-preview-navigation fullscreen-preview-next" aria-label="Next file preview" onClick={onNext}><ChevronRight size={24} /></button>}
        </div>
      </section>
    </div>,
    document.body,
  );
}

function FilePreviewCarousel({ files, ariaLabel, getFileKey, getFileName, renderPreview, onDownloadFile }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [fullScreenIndex, setFullScreenIndex] = useState(null);
  const [fullScreenDirection, setFullScreenDirection] = useState(0);
  const trackRef = useRef(null);
  const closeFullScreen = useCallback(() => {
    setFullScreenDirection(0);
    setFullScreenIndex(null);
  }, []);
  const showPreviousFullScreen = useCallback(() => {
    setFullScreenDirection(-1);
    setFullScreenIndex((index) => Math.max(0, index - 1));
  }, []);
  const showNextFullScreen = useCallback(() => {
    setFullScreenDirection(1);
    setFullScreenIndex((index) => Math.min(files.length - 1, index + 1));
  }, [files.length]);
  const openFullScreen = (index) => {
    setFullScreenDirection(0);
    setFullScreenIndex(index);
  };

  useEffect(() => {
    if (activeIndex >= files.length) setActiveIndex(Math.max(0, files.length - 1));
  }, [activeIndex, files.length]);

  const handleScroll = () => {
    const track = trackRef.current;
    if (!track || !track.clientWidth) return;
    const nextIndex = Math.min(files.length - 1, Math.round(track.scrollLeft / track.clientWidth));
    setActiveIndex((current) => current === nextIndex ? current : nextIndex);
  };

  const scrollToIndex = (index) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: index * track.clientWidth, behavior: "smooth" });
  };

  return <div className="file-preview-carousel">
    <div className="file-preview-carousel-toolbar">
      <div className="file-preview-carousel-selection">
        <span>{activeIndex + 1} of {files.length} files</span>
        {files.length > 1 && <select
          className="file-preview-carousel-select"
          aria-label="Select document preview"
          value={activeIndex}
          onChange={(event) => scrollToIndex(Number(event.target.value))}
        >
          {files.map((file, index) => <option key={getFileKey(file, index)} value={index}>{getFileName(file)}</option>)}
        </select>}
      </div>
      <div className="file-preview-carousel-controls">
        {onDownloadFile && <button type="button" className="button button-secondary file-preview-download" aria-label={`Download ${getFileName(files[activeIndex])}`} onClick={() => onDownloadFile(files[activeIndex])}><ArrowDownToLine size={14} /> Download</button>}
        {files.length > 1 && <>
          <button type="button" className="icon-button" aria-label="Previous file preview" disabled={activeIndex === 0} onClick={() => scrollToIndex(activeIndex - 1)}><ChevronLeft size={16} /></button>
          <button type="button" className="icon-button" aria-label="Next file preview" disabled={activeIndex === files.length - 1} onClick={() => scrollToIndex(activeIndex + 1)}><ChevronRight size={16} /></button>
        </>}
      </div>
    </div>
    <div ref={trackRef} className="file-preview-carousel-track" role="region" aria-label={ariaLabel} tabIndex={0} onScroll={handleScroll}>
      {files.map((file, index) => <section
        className="file-preview-carousel-slide"
        key={getFileKey(file, index)}
        aria-label={`File ${index + 1} of ${files.length}: ${getFileName(file)}`}
      >
        <div className="file-preview-carousel-slide-heading">
          <strong className="file-preview-carousel-title" title={getFileName(file)}>{getFileName(file)}</strong>
          {isInlinePreviewSupported(getFileName(file)) && <button type="button" className="icon-button" aria-label={`Open ${getFileName(file)} full screen`} onClick={() => openFullScreen(index)}><Maximize2 size={15} /></button>}
        </div>
        {Math.abs(index - activeIndex) <= 1
          ? <div className={isInlinePreviewSupported(getFileName(file)) ? "file-preview-carousel-content file-preview-expandable" : "file-preview-carousel-content"} onClick={isInlinePreviewSupported(getFileName(file)) ? () => openFullScreen(index) : undefined}>{renderPreview(file)}</div>
          : <div className="file-preview-message">Scroll to this file to load its preview.</div>}
      </section>)}
    </div>
    {fullScreenIndex !== null && files[fullScreenIndex] && <FullscreenPreviewModal
      fileName={getFileName(files[fullScreenIndex])}
      transitionDirection={fullScreenDirection}
      transitionKey={fullScreenIndex}
      closeOnOutsidePreview={isImagePreview(getFileName(files[fullScreenIndex]))}
      onClose={closeFullScreen}
      onPrevious={fullScreenIndex > 0 ? showPreviousFullScreen : undefined}
      onNext={fullScreenIndex < files.length - 1 ? showNextFullScreen : undefined}
    >
      {renderPreview(files[fullScreenIndex])}
    </FullscreenPreviewModal>}
  </div>;
}

function ReportPackageAction({ report, onDownload }) {
  return <div className="report-package-action">
    <div><strong>Report package</strong><small>PDF summary and all evidence files in one ZIP</small></div>
    <button type="button" className="button button-secondary" aria-label={`Download PDF and evidence ZIP for ${report.title}`} onClick={() => onDownload(report)}><ArrowDownToLine size={15} /> Download</button>
  </div>;
}

function ReportAttachments({ report, onDownload }) {
  const files = report.files?.length ? report.files : [report];

  return <div className="report-attachments">
    <div className="report-attachment-preview">
      <FilePreviewCarousel
        key={report.id}
        files={files}
        ariaLabel={`Previews for ${report.title}`}
        getFileKey={(file, index) => file.id || `${file.fileName}-${index}`}
        getFileName={(file) => file.fileName}
        onDownloadFile={(file) => onDownload(report, file)}
        renderPreview={(file) => <ReportFilePreview
          fileName={file.fileName}
          fileSizeBytes={file.fileSizeBytes}
          reportId={report.id}
          fileId={file.id}
          onDownload={() => onDownload(report, file)}
        />}
      />
    </div>
  </div>;
}

function ReportFilesDialog({ report, onClose, onDownload, presencePhase }) {
  const fileCount = report.files?.length || 1;

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== "Escape" || document.querySelector(".fullscreen-preview-dialog")) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return <div className={`modal-backdrop report-files-dialog-backdrop presence-${presencePhase}`} aria-hidden={presencePhase === "exit" ? true : undefined} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="upload-modal report-files-modal" role="dialog" aria-modal="true" aria-labelledby="report-files-title">
        <div className="modal-heading">
          <div>
            <span className="modal-icon"><FileText size={19} /></span>
            <div><h2 id="report-files-title">Report attachments</h2><p>{report.title} · {fileCount} {fileCount === 1 ? "file" : "files"}</p></div>
          </div>
          <button type="button" className="icon-button" aria-label="Close attachments" onClick={onClose}><X size={19} /></button>
        </div>
        <ReportAttachments report={report} onDownload={onDownload} />
      </section>
  </div>;
}

function CommentReactionsDialog({ comment, activeReaction, onClose, onFilterChange }) {
  const closeButtonRef = useRef(null);
  const reactions = comment.reactions || [];
  const reactors = reactions.flatMap(({ reaction, reactors: reactionUsers }) =>
    reactionUsers.map((reactor, index) => ({ ...reactor, reaction, key: `${reaction}-${reactor.name}-${index}` })),
  );
  const visibleReactors = activeReaction === "all"
    ? reactors
    : reactors.filter((reactor) => reactor.reaction === activeReaction);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [onClose]);

  return createPortal(
    <div className="comment-reactions-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="comment-reactions-dialog" role="dialog" aria-modal="true" aria-labelledby="comment-reactions-title">
        <div className="comment-reactions-heading">
          <strong id="comment-reactions-title">Reactions</strong>
          <button ref={closeButtonRef} type="button" className="icon-button" aria-label="Close reactors" onClick={onClose}><X size={17} /></button>
        </div>
        <div className="comment-reactions-filters" aria-label="Filter reactors by reaction">
          <button type="button" aria-pressed={activeReaction === "all"} onClick={() => onFilterChange("all")}>All <span>{reactors.length}</span></button>
          {reactions.map(({ reaction, count }) => <button
            type="button"
            key={reaction}
            aria-pressed={activeReaction === reaction}
            onClick={() => onFilterChange(reaction)}
          >{reaction} <span>{count}</span></button>)}
        </div>
        <div className="comment-reactor-list" role="list">
          {visibleReactors.map((reactor) => {
            const initials = reactor.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
            return <div className="comment-reactor-row" role="listitem" key={reactor.key}>
              <span className="comment-reactor-avatar" aria-hidden="true">{initials}</span>
              <strong>{reactor.name}</strong>
              <span className="comment-reactor-emoji" aria-label={reportCommentReactions.find(({ emoji }) => emoji === reactor.reaction)?.label}>{reactor.reaction}</span>
            </div>;
          })}
        </div>
      </section>
    </div>,
    document.body,
  );
}

function CommentReactionBar({ comment, updatingReactions, onToggle }) {
  const [activeReaction, setActiveReaction] = useState(null);
  const closeDialog = useCallback(() => setActiveReaction(null), []);
  const setReactionFilter = useCallback((reaction) => setActiveReaction(reaction), []);
  const totalReactions = comment.reactions?.reduce((total, reaction) => total + reaction.count, 0) || 0;

  return <>
    <div className="report-comment-reactions" role="group" aria-label={`Reactions to ${comment.authorName}'s comment`}>
      {reportCommentReactions.map(({ emoji, label }) => {
        const reaction = comment.reactions?.find((item) => item.reaction === emoji);
        const requestKey = `${comment.id}:${emoji}`;
        return <span className={`report-comment-reaction-chip ${reaction?.reactedByMe ? "report-comment-reaction-selected" : ""}`} key={emoji}>
          <button
            type="button"
            className="report-comment-reaction"
            aria-label={`React with ${label}`}
            aria-pressed={Boolean(reaction?.reactedByMe)}
            disabled={updatingReactions.has(requestKey)}
            onClick={() => onToggle(comment, emoji)}
          >{emoji}</button>
          {reaction && <button
            type="button"
            className="report-comment-reaction-count"
            aria-label={`View ${reaction.count} ${label} reactors`}
            title={`See who reacted with ${label}`}
            onClick={() => setActiveReaction(emoji)}
          >{reaction.count}</button>}
        </span>;
      })}
      {totalReactions > 0 && <button type="button" className="report-comment-reactor-open" onClick={() => setActiveReaction("all")}>
        {totalReactions} {totalReactions === 1 ? "reaction" : "reactions"}
      </button>}
    </div>
    {activeReaction && <CommentReactionsDialog
      comment={comment}
      activeReaction={activeReaction}
      onClose={closeDialog}
      onFilterChange={setReactionFilter}
    />}
  </>;
}

function ReportEditModal({ report, maxUploadBytes, isSaving, onClose, onSave, presencePhase }) {
  const [title, setTitle] = useState(report.title);
  const [description, setDescription] = useState(report.description || "");
  const [reportDate, setReportDate] = useState(report.date);
  const [removedFileIds, setRemovedFileIds] = useState([]);
  const [removeLegacyFile, setRemoveLegacyFile] = useState(false);
  const [newFiles, setNewFiles] = useState([]);
  const [error, setError] = useState("");
  const fileInput = useRef(null);
  const attachments = report.files?.length ? report.files : [report];
  const retainedCount = attachments.filter((file) => file.id
    ? !removedFileIds.includes(file.id)
    : !removeLegacyFile).length;
  const evidenceCount = retainedCount + newFiles.length;

  const submit = async (event) => {
    event.preventDefault();
    const fileError = validateAdditionalReportFiles(newFiles, maxUploadBytes);
    if (fileError) {
      setError(fileError);
      return;
    }
    if (evidenceCount === 0) {
      setError("A report must keep at least one evidence attachment.");
      return;
    }
    const body = new FormData();
    body.append("title", title);
    body.append("description", description);
    body.append("reportDate", reportDate);
    body.append("removeFileIds", JSON.stringify(removedFileIds));
    body.append("removeLegacyFile", String(removeLegacyFile));
    for (const file of newFiles) body.append("files", file);
    setError(await onSave(report, body) || "");
  };

  const toggleRemoval = (file) => {
    if (!file.id) {
      setRemoveLegacyFile((current) => !current);
      setError("");
      return;
    }
    setRemovedFileIds((current) => current.includes(file.id)
      ? current.filter((id) => id !== file.id)
      : [...current, file.id]);
    setError("");
  };

  return <div className={`modal-backdrop presence-${presencePhase}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) onClose(); }}>
    <section className="upload-modal report-edit-modal" role="dialog" aria-modal="true" aria-labelledby="report-edit-title">
      <div className="modal-heading">
        <div><span className="modal-icon"><Pencil size={18} /></span><div><h2 id="report-edit-title">Edit report</h2><p>Update report details and evidence attachments.</p></div></div>
        <button type="button" className="icon-button" aria-label="Close report editor" disabled={isSaving} onClick={onClose}><X size={19} /></button>
      </div>
      <form onSubmit={submit}>
        <label className="form-label">Report title <span className="required">*</span>
          <input required maxLength="160" value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="form-label">Description <span className="optional">(optional)</span>
          <textarea rows="3" maxLength="2000" value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="form-label">Report date <span className="required">*</span>
          <input type="date" required value={reportDate} onChange={(event) => setReportDate(event.target.value)} />
        </label>
        <div className="form-label">Evidence attachments <span className="required">*</span></div>
        <div className="report-edit-files">
          {attachments.map((file, index) => {
            const removed = file.id ? removedFileIds.includes(file.id) : removeLegacyFile;
            return <div className={`report-edit-file ${removed ? "report-edit-file-removed" : ""}`} key={file.id || `${file.fileName}-${index}`}>
              <span className="file-icon"><FileText size={16} /></span>
              <div><strong>{file.fileName}</strong><small>{file.fileSize || report.fileSize}</small></div>
              <button type="button" className="button button-secondary" disabled={isSaving} onClick={() => toggleRemoval(file)}>{removed ? "Keep" : "Remove"}</button>
            </div>;
          })}
          {newFiles.map((file, index) => <div className="report-edit-file" key={`${file.name}-${file.size}-${file.lastModified}`}>
            <span className="file-icon"><Upload size={16} /></span>
            <div><strong>{file.name}</strong><small>New evidence · {(file.size / (1024 * 1024)).toFixed(2)} MB</small></div>
            <button type="button" className="button button-secondary" disabled={isSaving} onClick={() => setNewFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}>Remove</button>
          </div>)}
        </div>
        <input ref={fileInput} className="sr-only" aria-label="Add evidence attachments" type="file" accept={reportFileAccept} multiple onChange={(event) => {
          setNewFiles((current) => [...current, ...Array.from(event.target.files || [])]);
          setError("");
          event.target.value = "";
        }} />
        <button type="button" className="button button-secondary report-edit-add-file" disabled={isSaving} onClick={() => fileInput.current?.click()}><Plus size={15} /> Add evidence</button>
        <p className="report-edit-evidence-count">{evidenceCount} evidence file{evidenceCount === 1 ? "" : "s"} will remain · {formatUploadLimit(maxUploadBytes)} max per new file</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="modal-footer">
          <span><ShieldCheck size={15} /> At least one evidence file is required</span>
          <div>
            <button type="button" className="button button-secondary" disabled={isSaving} onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={isSaving || evidenceCount === 0}><Check size={16} /> {isSaving ? "Saving…" : "Save changes"}</button>
          </div>
        </div>
      </form>
    </section>
  </div>;
}

function ScreenTransition({ screenKey, children }) {
  const [screen, setScreen] = useState({ key: screenKey, children });
  const [phase, setPhase] = useState("enter");

  useEffect(() => {
    if (screen.key === screenKey) {
      setPhase((current) => current === "exit" ? "enter" : current);
      return undefined;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setScreen({ key: screenKey, children });
      setPhase("stable");
      return undefined;
    }

    setPhase("exit");
    const timeout = window.setTimeout(() => {
      setScreen({ key: screenKey, children });
      setPhase("enter");
    }, 160);
    return () => window.clearTimeout(timeout);
  }, [screen.key, screenKey]);

  useEffect(() => {
    if (phase !== "enter") return undefined;
    const timeout = window.setTimeout(() => setPhase("stable"), 240);
    return () => window.clearTimeout(timeout);
  }, [phase]);

  return <div className={`screen-transition screen-transition-${phase}`}>
    {screen.key === screenKey ? children : screen.children}
  </div>;
}

function AnimatedPresence({ show, children }) {
  const childRef = useRef(null);
  const closeTimer = useRef(null);
  const [phase, setPhase] = useState(show ? "enter" : "closed");

  if (show) childRef.current = children;

  useEffect(() => {
    window.clearTimeout(closeTimer.current);
    if (show) {
      setPhase("enter");
      return undefined;
    }
    if (!childRef.current) {
      setPhase("closed");
      return undefined;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      childRef.current = null;
      setPhase("closed");
      return undefined;
    }
    setPhase("exit");
    closeTimer.current = window.setTimeout(() => {
      childRef.current = null;
      setPhase("closed");
    }, 220);
    return () => window.clearTimeout(closeTimer.current);
  }, [show]);

  const child = show ? children : childRef.current;
  const presencePhase = show && phase === "closed" ? "enter" : phase;
  if (!child || presencePhase === "closed") return null;
  if (!React.isValidElement(child)) return child;
  const componentProps = typeof child.type === "string" ? {} : { presencePhase };
  return React.cloneElement(child, {
    className: [child.props.className, `presence-${presencePhase}`].filter(Boolean).join(" "),
    ...componentProps,
    "aria-hidden": presencePhase === "exit" ? true : child.props["aria-hidden"],
  });
}

function App() {
  const [user, setUser] = useState(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [authMessage, setAuthMessage] = useState("");

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        const response = await fetch("/api/auth/session", { credentials: "include" });
        if (response.status === 401) return;
        if (!(response.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
          throw new Error("The sign-in API returned a non-JSON response. Check /api/health and verify the Vite API proxy is connected.");
        }

        const result = await response.json();
        if (!response.ok || !result || result.success !== true || !result.user
          || typeof result.user.name !== "string" || typeof result.user.role !== "string") {
          throw new Error(result.message || "Unable to verify your sign-in. Reports remain locked.");
        }
        if (active) {
          setUser({
            name: result.user.name || result.user.username,
            role: result.user.role.toLowerCase(),
            punchId: result.user.punchId || result.user.username || "",
            projectId: result.user.projectId || null,
            projectIds: result.user.projectIds || [],
            projectManagerProjectIds: result.user.projectManagerProjectIds || [],
          });
        }
      } catch (error) {
        if (active) {
          setAuthMessage(error instanceof Error ? error.message : "Unable to verify your sign-in. Reports remain locked.");
        }
      } finally {
        if (active) setIsCheckingSession(false);
      }
    };

    void restoreSession();
    return () => { active = false; };
  }, []);

  const signOut = async () => {
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    });
    if (!(response.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      throw new Error("The authentication service did not confirm sign-out.");
    }
    const result = await response.json();
    if (!response.ok || !result || result.success !== true) {
      throw new Error(result.message || "Unable to sign out.");
    }
    setUser(null);
    setAuthMessage("");
  };

  if (isCheckingSession) {
    return <main className="auth-loading" role="status">Checking your sign-in…</main>;
  }
  if (!user) {
    return <Login onLogin={(account) => { setUser(account); setAuthMessage(""); }} serviceMessage={authMessage} />;
  }
  return <Workspace user={user} onLogout={signOut} onUserUpdated={(updatedUser) => setUser((current) => ({ ...current, ...updatedUser }))} />;
}

function Workspace({ user, onLogout, onUserUpdated }) {
  const [activePage, setActivePage] = useState(user.role === "project_manager" && user.projectManagerProjectIds?.length ? "Reports" : "Overview");
  const [clockNow, setClockNow] = useState(() => new Date());
  const [projects, setProjects] = useState([]);
  const [manpower, setManpower] = useState([]);
  const [manpowerTransferLog, setManpowerTransferLog] = useState([]);
  const [manpowerSearch, setManpowerSearch] = useState("");
  const [selectedManpowerPunchIds, setSelectedManpowerPunchIds] = useState([]);
  const [isDeletingManpowerSelection, setIsDeletingManpowerSelection] = useState(false);
  const [isBulkTransferOpen, setIsBulkTransferOpen] = useState(false);
  const [bulkTransferProjectIds, setBulkTransferProjectIds] = useState([]);
  const [bulkTransferMode, setBulkTransferMode] = useState("replace");
  const [bulkTransferError, setBulkTransferError] = useState("");
  const [isBulkTransferringManpower, setIsBulkTransferringManpower] = useState(false);
  const [updatingProjectManagerAccessPunchId, setUpdatingProjectManagerAccessPunchId] = useState(null);
  const [deletingManpowerPunchId, setDeletingManpowerPunchId] = useState(null);
  const [transferringManpowerPunchId, setTransferringManpowerPunchId] = useState(null);
  const [transferPerson, setTransferPerson] = useState(null);
  const [transferProjectIds, setTransferProjectIds] = useState([]);
  const [transferProjectMode, setTransferProjectMode] = useState("replace");
  const [transferProjectError, setTransferProjectError] = useState("");
  const [projectManagerPerson, setProjectManagerPerson] = useState(null);
  const [projectManagerProjectId, setProjectManagerProjectId] = useState("");
  const [projectManagerError, setProjectManagerError] = useState("");
  const [assigningProjectManagerPunchId, setAssigningProjectManagerPunchId] = useState(null);
  const [reportLogPerson, setReportLogPerson] = useState(null);
  const [employeeReportsRequestId, setEmployeeReportsRequestId] = useState(0);
  const [employeeReports, setEmployeeReports] = useState([]);
  const [isEmployeeReportsLoading, setIsEmployeeReportsLoading] = useState(false);
  const [employeeReportsError, setEmployeeReportsError] = useState("");
  const [summaryPopover, setSummaryPopover] = useState(null);
  const [projectFilter, setProjectFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [dateFromFilter, setDateFromFilter] = useState(today);
  const [dateToFilter, setDateToFilter] = useState(today);
  const [reports, setReports] = useState([]);
  const [selectedReportIds, setSelectedReportIds] = useState([]);
  const [isDeletingReports, setIsDeletingReports] = useState(false);
  const [isDataLoading, setIsDataLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [maxUploadBytes, setMaxUploadBytes] = useState(512 * 1024 * 1024);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [selectedReport, setSelectedReport] = useState(null);
  const [attachmentReport, setAttachmentReport] = useState(null);
  const [reportComments, setReportComments] = useState([]);
  const [reportCommentSearch, setReportCommentSearch] = useState("");
  const [isLoadingReportComments, setIsLoadingReportComments] = useState(false);
  const [reportCommentsError, setReportCommentsError] = useState("");
  const [reportCommentDraft, setReportCommentDraft] = useState("");
  const [isSubmittingReportComment, setIsSubmittingReportComment] = useState(false);
  const [updatingCommentReactions, setUpdatingCommentReactions] = useState(new Set());
  const [editingReport, setEditingReport] = useState(null);
  const [isSavingReport, setIsSavingReport] = useState(false);
  const [isProjectFormOpen, setIsProjectFormOpen] = useState(false);
  const [isManpowerFormOpen, setIsManpowerFormOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [editingManpower, setEditingManpower] = useState(null);
  const [projectForm, setProjectForm] = useState({ name: "", description: "", color: "blue", managerPunchId: "" });
  const [manpowerForm, setManpowerForm] = useState({
    punchId: "",
    name: "",
    designation: "",
    projectAssignmentIds: [],
    adminAccess: false,
    projectManagerProjectIds: [],
  });
  const [projectFormError, setProjectFormError] = useState("");
  const [manpowerFormError, setManpowerFormError] = useState("");
  const [manpowerFormPassword, setManpowerFormPassword] = useState({ punchId: null, value: null, loading: false, error: "" });
  const [notice, setNotice] = useState("");
  const [notifications, setNotifications] = useState([]);
  const [notificationError, setNotificationError] = useState("");
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const [highlightCommentId, setHighlightCommentId] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [deviceEmployeePunchId, setDeviceEmployeePunchId] = useState("");
  const [activeManpowerTab, setActiveManpowerTab] = useState("directory");
  const [profileForm, setProfileForm] = useState({ displayName: user.name, currentPassword: "", newPassword: "", confirmPassword: "" });
  const [profileError, setProfileError] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [passwordDialog, setPasswordDialog] = useState(null);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [passwordDialogError, setPasswordDialogError] = useState("");
  const [isSavingManagedPassword, setIsSavingManagedPassword] = useState(false);
  const [passwordDetails, setPasswordDetails] = useState(null);
  const [form, setForm] = useState({ projectId: "", date: today, title: "", description: "" });
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [isUploadConfirming, setIsUploadConfirming] = useState(false);
  const fileInput = useRef(null);
  const cameraInput = useRef(null);
  const profileMenuRef = useRef(null);
  const refreshTimer = useRef(null);
  const previousCommentReportId = useRef(null);
  const currentUser = user.name;
  const greetingName = currentUser.trim().split(/\s+/)[0];
  const currentHour = clockNow.getHours();
  const timeGreeting = currentHour >= 5 && currentHour < 12
    ? "Good morning"
    : currentHour >= 12 && currentHour < 17
      ? "Good afternoon"
      : "Good evening";
  const clockTime = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(clockNow);
  const clockDate = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(clockNow);
  const userInitials = currentUser.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const isAdministrator = user.role === "admin" || user.role === "super_admin";
  const isSuperUser = user.role === "super_admin";
  const isProjectMember = Boolean(user.projectIds?.length || user.projectId);
  const isProjectManager = !isAdministrator && user.role === "project_manager" && Boolean(user.projectManagerProjectIds?.length);
  const canManageOwnPassword = ["employee", "project_manager"].includes(user.role);
  const canManageProjectReports = isAdministrator || isProjectManager;
  const canEditReports = isSuperUser || isProjectManager;
  const canUploadReports = isAdministrator || user.role === "employee" || user.role === "project_manager";
  const accessibleProjectIds = new Set([
    ...(user.projectIds || []),
    ...(user.projectManagerProjectIds || []),
    user.projectId,
  ].filter(Boolean).map(String));
  const canCommentOnSelectedReport = Boolean(
    isAdministrator
      || (selectedReport && accessibleProjectIds.has(String(selectedReport.projectId))),
  );
  useEffect(() => {
    if (!selectedReport || attachmentReport) return undefined;
    const handleKeyDown = (event) => {
      if (event.key !== "Escape"
        || document.querySelector(".fullscreen-preview-dialog, .comment-reactions-dialog")) return;
      event.preventDefault();
      event.stopPropagation();
      setSelectedReport(null);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [attachmentReport, selectedReport]);
  const projectColors = ["blue", "orange", "green", "purple"];
  const projectOptions = [
    { id: "all", name: isProjectManager || (!isAdministrator && isProjectMember) ? "All assigned projects" : "All projects" },
    ...projects,
  ];
  const selectProjectFilter = (selectedProjectId) => {
    const selectedProject = projects.find((project) => String(project.id) === selectedProjectId);
    setProjectFilter(selectedProjectId === "all" ? "all" : selectedProject?.id ?? projectFilter);
  };
  const isSigningOut = useRef(false);

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const requestLogout = useCallback(() => {
    if (isSigningOut.current) return;
    isSigningOut.current = true;
    setIsProfileMenuOpen(false);
    onLogout().catch((error) => {
      isSigningOut.current = false;
      setNotice(error instanceof Error ? error.message : "Unable to sign out.");
      window.setTimeout(() => setNotice(""), 5000);
    });
  }, [onLogout]);

  const refreshCurrentPage = useCallback(() => {
    setRefreshVersion((version) => version + 1);
    setIsRefreshing(true);
    window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => {
      setIsRefreshing(false);
      refreshTimer.current = null;
    }, 900);
  }, []);

  useEffect(() => {
    const handleRefreshShortcut = (event) => {
      const standardRefresh = (event.ctrlKey || event.metaKey)
        && !event.shiftKey
        && !event.altKey
        && event.key.toLowerCase() === "r";
      const functionRefresh = event.key === "F5"
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey;
      if (!standardRefresh && !functionRefresh) return;
      event.preventDefault();
      event.stopPropagation();
      refreshCurrentPage();
    };

    window.addEventListener("keydown", handleRefreshShortcut, true);
    return () => window.removeEventListener("keydown", handleRefreshShortcut, true);
  }, [refreshCurrentPage]);

  useEffect(() => () => window.clearTimeout(refreshTimer.current), []);

  useEffect(() => {
    let active = true;
    const loadWorkspace = async () => {
      try {
        const [projectResult, reportResult, configResult] = await Promise.all([
          apiRequest("/api/projects"),
          apiRequest(isAdministrator ? "/api/reports" : isProjectManager ? "/api/reports/managed" : "/api/reports/mine"),
          apiRequest("/api/config"),
        ]);
        const [manpowerResult, transferLogResult] = isAdministrator
          ? await Promise.all([apiRequest("/api/manpower"), apiRequest("/api/manpower/transfers")])
          : [null, null];
        if (!active) return;
        setProjects(projectResult.data);
        setReports(reportResult.data);
        if (isProjectManager) {
          setProjectFilter((current) => current === "all"
            || projectResult.data.some((project) => String(project.id) === String(current))
            ? current
            : "all");
        }
        setMaxUploadBytes(configResult.maxUploadBytes);
        if (manpowerResult) setManpower(manpowerResult.data);
        if (transferLogResult) setManpowerTransferLog(transferLogResult.data);
      } catch (error) {
        if (active) setNotice(error instanceof Error ? error.message : "Unable to load project data.");
      } finally {
        if (active) setIsDataLoading(false);
      }
    };

    void loadWorkspace();
    return () => { active = false; };
  }, [isAdministrator, isProjectManager, refreshVersion, user.projectManagerProjectIds]);

  useEffect(() => {
    let active = true;
    const loadNotifications = () => {
      apiRequest("/api/reports/notifications")
        .then((result) => {
          if (active) {
            setNotifications(result.data);
            setNotificationError("");
          }
        })
        .catch((error) => {
          if (active) setNotificationError(error instanceof Error ? error.message : "Unable to load notifications.");
        });
    };
    loadNotifications();
    const interval = window.setInterval(loadNotifications, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [refreshVersion]);

  useEffect(() => {
    if (!selectedReport) {
      previousCommentReportId.current = null;
      return undefined;
    }
    let active = true;
    if (previousCommentReportId.current !== selectedReport.id) {
      setReportComments([]);
      setReportCommentSearch("");
      setReportCommentsError("");
      setReportCommentDraft("");
      previousCommentReportId.current = selectedReport.id;
    }
    setIsLoadingReportComments(true);
    apiRequest(`/api/reports/${encodeURIComponent(selectedReport.id)}/comments`)
      .then((result) => {
        if (active) setReportComments(result.data);
      })
      .catch((error) => {
        if (active) setReportCommentsError(error instanceof Error ? error.message : "Unable to load comments.");
      })
      .finally(() => {
        if (active) setIsLoadingReportComments(false);
      });
    return () => { active = false; };
  }, [refreshVersion, selectedReport?.id]);

  useEffect(() => {
    if (!highlightCommentId || !reportComments.length) return undefined;
    const timeout = window.setTimeout(() => {
      const element = document.getElementById(`report-comment-${highlightCommentId}`);
      if (!element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add("report-comment-highlight");
      window.setTimeout(() => element.classList.remove("report-comment-highlight"), 3500);
    }, 120);
    return () => window.clearTimeout(timeout);
  }, [highlightCommentId, reportComments]);

  const openCommentNotification = async (notification) => {
    setIsNotificationCenterOpen(false);
    setHighlightCommentId(notification.commentId ? String(notification.commentId) : null);
    setReportCommentSearch("");
    const report = reports.find((item) => item.id === notification.reportId);
    setSelectedReport(report || {
      id: notification.reportId,
      projectId: notification.projectId,
      projectName: notification.projectName,
      title: notification.reportTitle,
      description: "",
      user: "",
      designation: "",
      date: notification.reportDate || "",
      files: [],
    });
    try {
      await apiRequest(`/api/reports/notifications/${encodeURIComponent(notification.id)}/read`, { method: "PATCH" });
      setNotifications((items) => items.map((item) => item.id === notification.id
        ? { ...item, readAt: new Date().toISOString() }
        : item));
    } catch (_error) {
      // The report still opens even if the read state cannot be saved.
    }
  };

  const markAllNotificationsRead = async () => {
    try {
      await apiRequest("/api/reports/notifications/read-all", { method: "PATCH" });
      setNotifications((items) => items.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update notifications.");
    }
  };

  useEffect(() => {
    if (!reportLogPerson) return undefined;
    let active = true;
    setIsEmployeeReportsLoading(true);
    setEmployeeReportsError("");
    apiRequest(`/api/reports/by-uploader/${encodeURIComponent(reportLogPerson.punchId)}`)
      .then((result) => {
        if (active) setEmployeeReports(result.data);
      })
      .catch((error) => {
        if (active) setEmployeeReportsError(error instanceof Error ? error.message : "Unable to load this employee's reports.");
      })
      .finally(() => {
        if (active) setIsEmployeeReportsLoading(false);
      });
    return () => { active = false; };
  }, [employeeReportsRequestId, refreshVersion, reportLogPerson?.punchId]);

  useEffect(() => {
    const handleLogoutShortcut = (event) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "l") return;
      event.preventDefault();
      requestLogout();
    };

    window.addEventListener("keydown", handleLogoutShortcut, true);
    return () => window.removeEventListener("keydown", handleLogoutShortcut, true);
  }, [requestLogout]);

  useEffect(() => {
    const closeProfileMenu = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) setIsProfileMenuOpen(false);
    };
    const handleProfileMenuKey = (event) => {
      if (event.key === "Escape") setIsProfileMenuOpen(false);
    };

    document.addEventListener("pointerdown", closeProfileMenu);
    window.addEventListener("keydown", handleProfileMenuKey);
    return () => {
      document.removeEventListener("pointerdown", closeProfileMenu);
      window.removeEventListener("keydown", handleProfileMenuKey);
    };
  }, []);

  useEffect(() => {
    if (!isNotificationCenterOpen) return undefined;
    const closeNotificationCenter = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setIsNotificationCenterOpen(false);
    };
    window.addEventListener("keydown", closeNotificationCenter, true);
    return () => window.removeEventListener("keydown", closeNotificationCenter, true);
  }, [isNotificationCenterOpen]);

  const hasInvalidDateRange = Boolean(dateFromFilter && dateToFilter && dateFromFilter > dateToFilter);
  const matchingReports = useMemo(() => reports.filter((report) => {
    const fileNames = report.files?.map((file) => file.fileName).join(" ") || report.fileName;
    const text = `${report.title} ${report.description} ${report.user} ${report.projectName || ""} ${fileNames}`.toLowerCase();
    const searchMatches = !search.trim() || text.includes(search.trim().toLowerCase());
    const dateMatches = !hasInvalidDateRange
      && (!dateFromFilter || report.date >= dateFromFilter)
      && (!dateToFilter || report.date <= dateToFilter);
    return searchMatches && dateMatches;
  }), [reports, search, dateFromFilter, dateToFilter, hasInvalidDateRange]);
  const filteredReportComments = useMemo(() => {
    const query = reportCommentSearch.trim().toLowerCase();
    if (!query) return reportComments;
    return reportComments.filter((comment) =>
      `${comment.body} ${comment.authorName} ${comment.authorDesignation}`.toLowerCase().includes(query),
    );
  }, [reportComments, reportCommentSearch]);
  const filteredReports = useMemo(() => matchingReports.filter((report) =>
    projectFilter === "all" || report.projectId === projectFilter,
  ), [matchingReports, projectFilter]);
  const allReportsSelected = reports.length > 0 && reports.every((report) => selectedReportIds.includes(report.id));
  const clearReportSelection = useCallback(() => setSelectedReportIds([]), []);
  const projectReportCounts = useMemo(() => {
    const counts = new Map(projects.map((project) => [project.id, 0]));
    matchingReports.forEach((report) => counts.set(report.projectId, (counts.get(report.projectId) || 0) + 1));
    return counts;
  }, [projects, matchingReports]);

  useEffect(() => {
    const handleSelectAllReports = (event) => {
      const selectAllShortcut = (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === "a";
      const clearShortcut = event.key === "Escape"
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && !event.shiftKey;
      if (!selectAllShortcut && !clearShortcut) return;
      if (!isSuperUser || !["Overview", "Reports"].includes(activePage) || document.querySelector('[role="dialog"]')) return;
      if (selectAllShortcut && reports.length === 0) return;
      const target = event.target;
      if (target instanceof HTMLElement
        && (target.isContentEditable || target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [role="textbox"]'))) {
        return;
      }

      event.preventDefault();
      if (clearShortcut || allReportsSelected) clearReportSelection();
      else setSelectedReportIds(reports.map((report) => report.id));
    };

    window.addEventListener("keydown", handleSelectAllReports);
    return () => window.removeEventListener("keydown", handleSelectAllReports);
  }, [activePage, allReportsSelected, clearReportSelection, isSuperUser, reports]);

  const filteredManpower = useMemo(() => manpower.filter((person) =>
    `${person.punchId} ${person.name} ${person.designation}`.toLowerCase().includes(manpowerSearch.trim().toLowerCase()),
  ), [manpower, manpowerSearch]);

  const openUpload = () => {
    if (!canUploadReports) return;
    setForm({
      projectId: isProjectManager
        ? String(user.projectManagerProjectIds[0])
        : projectFilter === "all" ? "" : projectFilter,
      date: today,
      title: "",
      description: "",
    });
    setSelectedFiles([]);
    setIsUploadConfirming(false);
    if (fileInput.current) fileInput.current.value = "";
    if (cameraInput.current) cameraInput.current.value = "";
    setIsUploadOpen(true);
  };

  const submitProfileSettings = async (event) => {
    event.preventDefault();
    if (!isSuperUser) return;
    setProfileError("");
    if (profileForm.newPassword !== profileForm.confirmPassword && (profileForm.newPassword || profileForm.confirmPassword)) {
      setProfileError("New password and confirmation do not match.");
      return;
    }

    setIsSavingProfile(true);
    try {
      const result = await apiRequest("/api/auth/profile", {
        method: "PATCH",
        body: {
          displayName: profileForm.displayName,
          currentPassword: profileForm.currentPassword,
          newPassword: profileForm.newPassword,
        },
      });
      onUserUpdated({ name: result.user.name });
      setProfileForm({ displayName: result.user.name, currentPassword: "", newPassword: "", confirmPassword: "" });
      setNotice("Administrator account updated.");
      window.setTimeout(() => setNotice(""), 5000);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Unable to update administrator account.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const openPasswordDialog = (person = null) => {
    setIsProfileMenuOpen(false);
    setPasswordDialog(person ? { kind: "managed", person } : { kind: "self" });
    setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    setPasswordDialogError("");
  };

  const viewManpowerPassword = async (person) => {
    setPasswordDetails({ person, password: "", loading: false, error: "" });
    if (!person.passwordViewable) {
      setPasswordDetails({
        person,
        password: "",
        loading: false,
        error: "This password was set before password viewing was enabled. The Super User can reset it to make it viewable.",
      });
      return;
    }
    setPasswordDetails({ person, password: "", loading: true, error: "" });
    try {
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/password`);
      setPasswordDetails({ person, password: result.data.password, loading: false, error: "" });
    } catch (error) {
      setPasswordDetails({ person, password: "", loading: false, error: error instanceof Error ? error.message : "Unable to view this password." });
    }
  };

  const loadManpowerFormPassword = async (person) => {
    if (!person.passwordSet) {
      setManpowerFormPassword({ punchId: person.punchId, value: null, loading: false, error: "" });
      return;
    }
    if (!person.passwordViewable) {
      setManpowerFormPassword({
        punchId: person.punchId,
        value: null,
        loading: false,
        error: "This password cannot be viewed. Set a new password to enable viewing.",
      });
      return;
    }

    setManpowerFormPassword({ punchId: person.punchId, value: null, loading: true, error: "" });
    try {
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/password`);
      setManpowerFormPassword((current) => current.punchId === person.punchId
        ? { punchId: person.punchId, value: result.data.password, loading: false, error: "" }
        : current);
    } catch (error) {
      setManpowerFormPassword((current) => current.punchId === person.punchId
        ? {
          punchId: person.punchId,
          value: null,
          loading: false,
          error: error instanceof Error ? error.message : "Unable to view this password.",
        }
        : current);
    }
  };

  const closePasswordDialog = () => {
    if (isSavingManagedPassword) return;
    setPasswordDialog(null);
    setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    setPasswordDialogError("");
  };

  const submitPasswordDialog = async (event) => {
    event.preventDefault();
    if (!passwordDialog || isSavingManagedPassword) return;
    const isSelf = passwordDialog.kind === "self";
    if ((isSelf && !canManageOwnPassword) || (!isSelf && !isSuperUser)) return;
    setPasswordDialogError("");
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordDialogError("New password and confirmation do not match.");
      return;
    }

    setIsSavingManagedPassword(true);
    try {
      if (isSelf) {
        await apiRequest("/api/auth/password", {
          method: "PATCH",
          body: {
            currentPassword: passwordForm.currentPassword,
            newPassword: passwordForm.newPassword,
          },
        });
        setNotice("Your sign-in password has been updated. Other sessions were signed out.");
      } else {
        const { person } = passwordDialog;
        await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/password`, {
          method: "PATCH",
          body: { newPassword: passwordForm.newPassword },
        });
        setManpower((items) => items.map((item) => item.punchId === person.punchId ? { ...item, passwordSet: true, passwordViewable: true } : item));
        setNotice(`${person.name}'s password was reset. Their existing sessions were signed out.`);
      }
      setPasswordDialog(null);
      setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      window.setTimeout(() => setNotice(""), 7000);
    } catch (error) {
      setPasswordDialogError(error instanceof Error ? error.message : "Unable to update this password.");
    } finally {
      setIsSavingManagedPassword(false);
    }
  };

  const clearAdminPassword = async (person) => {
    if (!isSuperUser || !person?.adminAccess || !person.passwordSet) return;
    if (!window.confirm(`Remove the sign-in password for ${person.name}? They will be able to sign in with Punch ID only.`)) return;
    try {
      await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/password`, { method: "DELETE" });
      setManpower((items) => items.map((item) => item.punchId === person.punchId
        ? { ...item, passwordSet: false, passwordViewable: false }
        : item));
      setNotice(`${person.name}'s password was removed. Punch ID-only sign-in is enabled.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to remove this password.");
    }
    window.setTimeout(() => setNotice(""), 6000);
  };

  const addSelectedFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;
    setSelectedFiles((current) => {
      const knownFiles = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      const next = [...current];
      for (const file of incoming) {
        const key = `${file.name}:${file.size}:${file.lastModified}`;
        if (!knownFiles.has(key)) {
          knownFiles.add(key);
          next.push(file);
        }
      }
      return next;
    });
    setIsUploadConfirming(false);
  };

  const openProjectForm = (project = null) => {
    if (project ? !isSuperUser : !isAdministrator) return;
    setEditingProject(project);
    setProjectForm(project
      ? { name: project.name, description: project.description || "", color: project.color, managerPunchId: project.managerPunchId || "" }
      : { name: "", description: "", color: projectColors[projects.length % projectColors.length], managerPunchId: "" });
    setProjectFormError("");
    setIsProjectFormOpen(true);
  };

  const renameProject = async (project, name) => {
    if (!isAdministrator) throw new Error("Administrator access is required.");
    const normalizedName = name.trim();
    if (projects.some((item) => String(item.id) !== String(project.id) && item.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase())) {
      throw new Error("A project with this name already exists.");
    }

    const result = await apiRequest(`/api/projects/${encodeURIComponent(project.id)}/name`, {
      method: "PATCH",
      body: { name: normalizedName },
    });
    setProjects((items) => items.map((item) => String(item.id) === String(project.id) ? { ...item, name: result.data.name } : item));
    setReports((items) => items.map((item) => String(item.projectId) === String(project.id) ? { ...item, projectName: result.data.name } : item));
    setManpower((items) => items.map((person) => ({
      ...person,
      projectName: String(person.projectId) === String(project.id) ? result.data.name : person.projectName,
      employeeProjects: (person.employeeProjects || []).map((item) => String(item.id) === String(project.id) ? { ...item, name: result.data.name } : item),
      projectManagerProjects: (person.projectManagerProjects || []).map((item) => String(item.id) === String(project.id) ? { ...item, name: result.data.name } : item),
    })));
  };

  const submitProject = async (event) => {
    event.preventDefault();
    if (editingProject ? !isSuperUser : !isAdministrator) return;
    const name = projectForm.name.trim();
    if (!name) return;
    const alreadyExists = projects.some((project) =>
      project.id !== editingProject?.id && project.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    if (alreadyExists) {
      setProjectFormError("A project with this name already exists.");
      return;
    }

    const { managerPunchId, ...projectDetails } = projectForm;
    let savedProject = null;
    try {
      const result = await apiRequest(
        editingProject ? `/api/projects/${editingProject.id}` : "/api/projects",
        {
          method: editingProject ? "PUT" : "POST",
          body: { ...projectDetails, name },
        },
      );
      savedProject = result.data;
      if (editingProject) {
        setProjects((items) => items.map((project) => project.id === editingProject.id
          ? { ...result.data, reportCount: project.reportCount, managerName: project.managerName, managerPunchId: project.managerPunchId }
          : project));
      } else {
        setProjects((items) => [...items, result.data].sort((a, b) => a.name.localeCompare(b.name)));
      }

      if (isAdministrator && managerPunchId !== (editingProject?.managerPunchId || "")) {
        await appointProjectManager(savedProject, managerPunchId || null);
      }
      setNotice(editingProject ? "Project details updated." : "Project added. You can now upload reports to it.");
      setIsProjectFormOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save the project.";
      if (savedProject && !editingProject) {
        // The project was created but the manager appointment failed; switch to editing it.
        setEditingProject(savedProject);
      }
      setProjectFormError(savedProject ? `Project saved, but the Project Manager was not assigned: ${message}` : message);
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const syncProjectManagerAssignment = (projectId, managerPunchId, managerName) => {
    const id = String(projectId);
    setProjects((items) => items.map((project) => project.id === id
      ? { ...project, managerName: managerPunchId ? managerName : null, managerPunchId }
      : project));
    setManpower((items) => items.map((person) => {
      const assignments = (person.projectManagerProjects || []).filter((project) => project.id !== id);
      if (person.punchId === managerPunchId) assignments.push({ id, name: managerName });
      return { ...person, projectManagerProjects: assignments };
    }));
  };

  const syncProjectManagerAssignments = (manager, previousAssignments, nextAssignments) => {
    const previousIds = new Set(previousAssignments.map((project) => String(project.id)));
    const nextById = new Map(nextAssignments.map((project) => [String(project.id), project]));
    const affectedIds = new Set([...previousIds, ...nextById.keys()]);
    setProjects((items) => items.map((project) => {
      if (!affectedIds.has(project.id)) return project;
      const assignment = nextById.get(project.id);
      return {
        ...project,
        managerName: assignment ? manager.name : null,
        managerPunchId: assignment ? manager.punchId : null,
      };
    }));
  };

  const toggleProjectManagerAccess = async (person) => {
    if (!isAdministrator || updatingProjectManagerAccessPunchId || person.adminAccess) return false;
    const appoint = !person.isProjectManager;
    const assignedProjects = person.projectManagerProjects || [];
    const prompt = appoint
      ? `Appoint ${person.name} as a Project Manager? You can then assign them to one or more projects.`
      : `Remove Project Manager appointment from ${person.name}? This also removes their assignments to ${assignedProjects.length} project${assignedProjects.length === 1 ? "" : "s"}.`;
    if (!window.confirm(prompt)) return false;

    setUpdatingProjectManagerAccessPunchId(person.punchId);
    let succeeded = false;
    try {
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/project-manager-access`, {
        method: "PATCH",
        body: { projectManagerAccess: appoint },
      });
      setManpower((items) => items.map((item) => item.punchId === person.punchId
        ? { ...item, ...result.data, projectManagerProjects: result.data.projectManagerProjects || [] }
        : item));
      if (!appoint) {
        for (const project of assignedProjects) {
          syncProjectManagerAssignment(project.id, null, null);
        }
      }
      setNotice(`${person.name} ${appoint ? "appointed as Project Manager" : "Project Manager appointment removed"}.`);
      succeeded = true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update Project Manager appointment.");
    } finally {
      setUpdatingProjectManagerAccessPunchId(null);
    }
    window.setTimeout(() => setNotice(""), 5000);
    return succeeded;
  };

  const toggleAdminAccess = async (person) => {
    if (!isSuperUser || !person || person.punchId === "0000" || updatingProjectManagerAccessPunchId) return;
    const grant = !person.adminAccess;
    if (!window.confirm(grant
      ? `Grant ${person.name} full administrator access? Their current ${person.isProjectManager ? "Project Manager" : "Employee"} role will be restored if Admin access is revoked.`
      : `Revoke ${person.name}'s Admin access and restore their ${person.adminBaseRole === "project_manager" ? "Project Manager" : "Employee"} role?`)) return;

    setUpdatingProjectManagerAccessPunchId(person.punchId);
    try {
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/admin-access`, {
        method: "PATCH",
        body: { adminAccess: grant },
      });
      setManpower((items) => items.map((item) => item.punchId === person.punchId
        ? { ...item, ...result.data }
        : item));
      setNotice(`${person.name} ${grant ? "granted Admin access" : `restored to ${result.data.isProjectManager ? "Project Manager" : "Employee"}`}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update Admin access.");
    } finally {
      setUpdatingProjectManagerAccessPunchId(null);
    }
    window.setTimeout(() => setNotice(""), 6000);
  };

  const appointProjectManager = async (project, managerPunchId) => {
    const result = await apiRequest(`/api/projects/${encodeURIComponent(project.id)}/manager`, {
      method: "PATCH",
      body: { punchId: managerPunchId },
    });
    syncProjectManagerAssignment(project.id, result.data.managerPunchId, result.data.managerName);
    return result.data;
  };

  const openManpowerForm = (person = null) => {
    if (!isSuperUser) return;
    setEditingManpower(person);
    setManpowerFormPassword(person
      ? { punchId: person.punchId, value: null, loading: false, error: "" }
      : { punchId: null, value: null, loading: false, error: "" });
    setManpowerForm(person
      ? {
        punchId: person.punchId,
        name: person.name,
        designation: person.designation,
        projectAssignmentIds: (person.employeeProjects || (person.projectId ? [{ id: person.projectId }] : []))
          .map((project) => String(project.id)),
        adminAccess: person.adminAccess,
        projectManagerProjectIds: (person.projectManagerProjects || []).map((project) => String(project.id)),
      }
      : { punchId: "", name: "", designation: "", projectAssignmentIds: [], adminAccess: false, projectManagerProjectIds: [] });
    setManpowerFormError("");
    setIsManpowerFormOpen(true);
    if (person) void loadManpowerFormPassword(person);
  };

  const submitManpower = async (event) => {
    event.preventDefault();
    if (!isSuperUser) return;
    const punchId = manpowerForm.punchId.trim();
    const name = manpowerForm.name.trim();
    const designation = manpowerForm.designation.trim();
    if (!/^\d{3,10}$/.test(punchId)) {
      setManpowerFormError("Punch ID must contain 3 to 10 digits.");
      return;
    }
    if (!name || !designation) return;
    const duplicateId = manpower.some((person) =>
      person.punchId !== editingManpower?.punchId && person.punchId === punchId,
    );
    if (duplicateId) {
      setManpowerFormError("That Punch ID is already in the manpower list.");
      return;
    }

    let profileSaved = false;
    let accountCreated = false;
    try {
      const result = await apiRequest(
        editingManpower
          ? `/api/manpower/${encodeURIComponent(editingManpower.punchId)}`
          : "/api/manpower",
        {
          method: editingManpower ? "PUT" : "POST",
          body: {
            punchId,
            name,
            designation,
            ...(!editingManpower ? { adminAccess: isSuperUser && manpowerForm.adminAccess } : {}),
          },
        },
      );
      if (editingManpower) {
        profileSaved = true;
        setEditingManpower(result.data);
        setManpower((items) => items.map((person) => person.punchId === editingManpower.punchId ? result.data : person));
        if (editingManpower.isProjectManager) {
          syncProjectManagerAssignments(
            result.data,
            editingManpower.projectManagerProjects || [],
            result.data.projectManagerProjects || [],
          );
        }

        let updatedAccount = result.data;
        if (isAdministrator && editingManpower.isProjectManager && editingManpower.active) {
          const assignments = await apiRequest(`/api/manpower/${encodeURIComponent(updatedAccount.punchId)}/project-manager-assignments`, {
            method: "PUT",
            body: { projectIds: manpowerForm.projectManagerProjectIds.map(Number) },
          });
          updatedAccount = assignments.data;
          syncProjectManagerAssignments(
            updatedAccount,
            editingManpower.projectManagerProjects || [],
            updatedAccount.projectManagerProjects || [],
          );
        } else if (isAdministrator && !editingManpower.isProjectManager) {
          const assignment = await apiRequest(`/api/manpower/${encodeURIComponent(updatedAccount.punchId)}/project-assignments`, {
            method: "PUT",
            body: { projectIds: manpowerForm.projectAssignmentIds.map(Number) },
          });
          updatedAccount = assignment.data;
        }
        setEditingManpower(updatedAccount);
        setManpower((items) => items.map((person) => person.punchId === updatedAccount.punchId ? updatedAccount : person));
        setNotice(isAdministrator ? "Manpower account and project assignments updated." : "Manpower account updated.");
      } else {
        accountCreated = true;
        setManpower((items) => [...items, result.data].sort((a, b) => a.name.localeCompare(b.name)));
        if (isAdministrator && manpowerForm.projectAssignmentIds.length) {
          setEditingManpower(result.data);
          const assignment = await apiRequest(`/api/manpower/${encodeURIComponent(result.data.punchId)}/project-assignments`, {
            method: "PUT",
            body: { projectIds: manpowerForm.projectAssignmentIds.map(Number) },
          });
          const updatedAccount = { ...result.data, ...assignment.data };
          setManpower((items) => items.map((person) => person.punchId === updatedAccount.punchId ? updatedAccount : person));
          setNotice("Manpower account added and assigned to project.");
        } else {
          setNotice("Manpower account added.");
        }
      }
      setIsManpowerFormOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save the manpower account.";
      setManpowerFormError(accountCreated
        ? `Account was added, but its project assignment could not be updated: ${message}`
        : profileSaved
        ? `Account details were saved, but project assignments could not be updated: ${message}`
        : message);
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const toggleManpowerActive = async (person) => {
    if (!isSuperUser) return;
    try {
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/active`, {
        method: "PATCH",
        body: { active: !person.active },
      });
      setManpower((items) => items.map((item) => item.punchId === person.punchId ? { ...item, ...result.data } : item));
      if (person.active) {
        for (const project of person.projectManagerProjects || []) {
          syncProjectManagerAssignment(project.id, null, null);
        }
      }
      setNotice(`${person.name} marked ${person.active ? "inactive" : "active"}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update the manpower account.");
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const copyManpowerPunchId = async (punchId) => {
    try {
      if (typeof navigator.clipboard?.writeText === "function") {
        await navigator.clipboard.writeText(punchId);
      } else {
        const textarea = document.createElement("textarea");
        const previousFocus = document.activeElement;
        textarea.value = punchId;
        textarea.readOnly = true;
        textarea.tabIndex = -1;
        textarea.setAttribute("aria-hidden", "true");
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        try {
          textarea.select();
          if (!document.execCommand("copy")) {
            throw new Error("Clipboard access is unavailable in this browser.");
          }
        } finally {
          textarea.remove();
          if (previousFocus instanceof HTMLElement) previousFocus.focus();
        }
      }
      setNotice(`Punch ID ${punchId} copied to clipboard.`);
    } catch (error) {
      setNotice(error instanceof Error
        ? `Unable to copy Punch ID: ${error.message}`
        : "Unable to copy Punch ID.");
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const openEmployeeReportLog = (person) => {
    if (!isAdministrator) return;
    setReportLogPerson(person);
    setEmployeeReportsRequestId((requestId) => requestId + 1);
    setEmployeeReports([]);
    setEmployeeReportsError("");
    setIsEmployeeReportsLoading(true);
  };

  const submitReport = (event) => {
    event.preventDefault();
    const error = validateReportFiles(selectedFiles, maxUploadBytes);
    if (error) {
      setNotice(error);
      return;
    }
    setIsUploadConfirming(true);
  };

  const submitReportComment = async (event) => {
    event.preventDefault();
    const body = reportCommentDraft.trim();
    if (!selectedReport || !body || isSubmittingReportComment) return;
    setIsSubmittingReportComment(true);
    setReportCommentsError("");
    try {
      const result = await apiRequest(`/api/reports/${encodeURIComponent(selectedReport.id)}/comments`, {
        method: "POST",
        body: { body },
      });
      setReportComments((comments) => [...comments, result.data]);
      setReportCommentDraft("");
    } catch (error) {
      setReportCommentsError(error instanceof Error ? error.message : "Unable to post your comment.");
    } finally {
      setIsSubmittingReportComment(false);
    }
  };

  const toggleReportCommentReaction = async (comment, reaction) => {
    const requestKey = `${comment.id}:${reaction}`;
    if (!selectedReport || updatingCommentReactions.has(requestKey)) return;
    const active = !comment.reactions?.some((item) => item.reaction === reaction && item.reactedByMe);
    setUpdatingCommentReactions((current) => new Set(current).add(requestKey));
    setReportCommentsError("");
    try {
      const result = await apiRequest(
        `/api/reports/${encodeURIComponent(selectedReport.id)}/comments/${encodeURIComponent(comment.id)}/reactions`,
        { method: "PUT", body: { reaction, active } },
      );
      setReportComments((comments) => comments.map((item) => item.id === comment.id
        ? { ...item, reactions: result.data }
        : item));
    } catch (error) {
      setReportCommentsError(error instanceof Error ? error.message : "Unable to update this reaction.");
    } finally {
      setUpdatingCommentReactions((current) => {
        const next = new Set(current);
        next.delete(requestKey);
        return next;
      });
    }
  };

  const confirmReportUpload = async () => {
    const error = validateReportFiles(selectedFiles, maxUploadBytes);
    if (error) {
      setIsUploadConfirming(false);
      setNotice(error);
      return;
    }
    const body = new FormData();
    body.append("projectId", form.projectId);
    body.append("reportDate", form.date);
    body.append("title", form.title);
    body.append("description", form.description);
    for (const file of selectedFiles) body.append("files", file);
    setIsUploading(true);
    try {
      const result = await apiRequest("/api/reports", { method: "POST", body });
      setReports((items) => [result.data, ...items]);
      setProjectFilter(form.projectId);
      setIsUploadOpen(false);
      setSelectedFiles([]);
      setIsUploadConfirming(false);
      setNotice(isAdministrator
        ? "Report uploaded and shared with the project."
        : isProjectMember
          ? "Report uploaded and shared with your assigned projects."
          : "Report uploaded and added to your report log.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to upload the report.");
    } finally {
      setIsUploading(false);
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const saveReportEdit = async (report, body) => {
    if (!canEditReports || isSavingReport) return "You do not have permission to edit this report.";
    setIsSavingReport(true);
    let resultMessage = "";
    try {
      const result = await apiRequest(`/api/reports/${encodeURIComponent(report.id)}`, { method: "PATCH", body });
      setReports((items) => items.map((item) => item.id === report.id ? result.data : item));
      setSelectedReport((current) => current?.id === report.id ? result.data : current);
      setEditingReport(null);
      setNotice(result.cleanupPendingCount
        ? "Report updated, but one or more previous evidence files could not be removed. Check server logs."
        : "Report updated.");
    } catch (error) {
      resultMessage = error instanceof Error ? error.message : "Unable to update the report.";
      setNotice(resultMessage);
    } finally {
      setIsSavingReport(false);
    }
    window.setTimeout(() => setNotice(""), 5000);
    return resultMessage;
  };

  const downloadReport = (report, attachment = null) => {
    const link = document.createElement("a");
    if (attachment) {
      link.href = attachment.id
        ? `/api/reports/${encodeURIComponent(report.id)}/files/${encodeURIComponent(attachment.id)}`
        : `/api/reports/${encodeURIComponent(report.id)}/file`;
      link.download = attachment.fileName || report.fileName;
    } else {
      link.href = `/api/reports/${encodeURIComponent(report.id)}/download`;
    }
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const exportProjectReports = (project) => {
    if (!canManageProjectReports) return;
    if (hasInvalidDateRange) {
      setNotice("Start date must be on or before end date.");
      return;
    }
    const query = new URLSearchParams();
    if (dateFromFilter) query.set("fromDate", dateFromFilter);
    if (dateToFilter) query.set("toDate", dateToFilter);
    const queryString = query.toString();
    const link = document.createElement("a");
    link.href = `/api/reports/project/${encodeURIComponent(project.id)}/export${queryString ? `?${queryString}` : ""}`;
    link.download = `${project.name}-reports${dateFromFilter || dateToFilter ? `-${dateFromFilter || "beginning"}-to-${dateToFilter || "present"}` : ""}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const exportAllProjectReports = () => {
    if (!canManageProjectReports) return;
    if (hasInvalidDateRange) {
      setNotice("Start date must be on or before end date.");
      return;
    }
    const query = new URLSearchParams();
    if (dateFromFilter) query.set("fromDate", dateFromFilter);
    if (dateToFilter) query.set("toDate", dateToFilter);
    const queryString = query.toString();
    const link = document.createElement("a");
    link.href = `/api/reports/projects/export${queryString ? `?${queryString}` : ""}`;
    link.download = `${isProjectManager ? "assigned-projects-reports" : "all-projects-reports"}${dateFromFilter || dateToFilter ? `-${dateFromFilter || "beginning"}-to-${dateToFilter || "present"}` : ""}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const archiveReport = async (report) => {
    if (!canEditReports || !window.confirm(`Archive "${report.title}"?`)) return;
    try {
      await apiRequest(`/api/reports/${encodeURIComponent(report.id)}/archive`, { method: "POST" });
      setReports((items) => items.filter((item) => item.id !== report.id));
      setSelectedReportIds((items) => items.filter((id) => id !== report.id));
      setNotice("Report archived.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to archive the report.");
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const toggleReportSelection = (reportId, selected) => {
    if (!isSuperUser) return;
    setSelectedReportIds((current) => selected
      ? [...new Set([...current, reportId])]
      : current.filter((id) => id !== reportId));
  };

  const toggleSelectAllReports = () => {
    if (!isSuperUser) return;
    if (allReportsSelected) clearReportSelection();
    else setSelectedReportIds(reports.map((report) => report.id));
  };

  const deleteSelectedReports = async () => {
    if (!isSuperUser || isDeletingReports || selectedReportIds.length === 0) return;
    const reportIds = [...selectedReportIds];
    if (!window.confirm(`Permanently delete ${reportIds.length} selected report${reportIds.length === 1 ? "" : "s"} and all attached evidence files? This cannot be undone.`)) return;

    setIsDeletingReports(true);
    let deletedCount = 0;
    let cleanupPendingCount = 0;
    let failureMessage = "";
    try {
      for (let offset = 0; offset < reportIds.length; offset += 100) {
        const batch = reportIds.slice(offset, offset + 100);
        try {
          const result = await apiRequest("/api/reports/selected", {
            method: "DELETE",
            body: { ids: batch },
          });
          const removedIds = new Set(batch);
          deletedCount += result.data.deletedCount;
          cleanupPendingCount += result.data.cleanupPendingCount;
          setReports((items) => items.filter((report) => !removedIds.has(report.id)));
          setSelectedReportIds((items) => items.filter((id) => !removedIds.has(id)));
          setSelectedReport((current) => current && removedIds.has(current.id) ? null : current);
        } catch (error) {
          failureMessage = error instanceof Error ? error.message : "Unable to delete the selected reports.";
          break;
        }
      }

      if (failureMessage) {
        setNotice(deletedCount
          ? `${deletedCount} reports were deleted before the remaining deletion failed: ${failureMessage}`
          : failureMessage);
      } else {
        setNotice(cleanupPendingCount
          ? `${deletedCount} report${deletedCount === 1 ? "" : "s"} deleted; ${cleanupPendingCount} evidence file${cleanupPendingCount === 1 ? "" : "s"} could not be removed. Check server logs.`
          : `${deletedCount} report${deletedCount === 1 ? "" : "s"} and attached evidence permanently deleted.`);
      }
    } finally {
      setIsDeletingReports(false);
    }
    window.setTimeout(() => setNotice(""), 7000);
  };

  const deleteManpowerAccount = async (person) => {
    if (!isSuperUser || deletingManpowerPunchId) return;
    const accountType = person.adminAccess ? "appointed administrator" : "employee";
    if (!window.confirm(`Permanently delete ${accountType} ${person.name} (Punch ID ${person.punchId})? Their submitted reports will remain with uploader attribution, but their account and sign-in sessions will be removed. This cannot be undone.`)) return;

    setDeletingManpowerPunchId(person.punchId);
    try {
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}`, { method: "DELETE" });
      setManpower((items) => items.filter((item) => item.punchId !== person.punchId));
      setSelectedManpowerPunchIds((ids) => ids.filter((id) => id !== person.punchId));
      for (const project of person.projectManagerProjects || []) {
        syncProjectManagerAssignment(project.id, null, null);
      }
      if (reportLogPerson?.punchId === person.punchId) {
        setReportLogPerson(null);
        setEmployeeReports([]);
      }
      setNotice(`${result.data.name} deleted. ${result.data.preservedReportCount} submitted report${result.data.preservedReportCount === 1 ? "" : "s"} and uploader attribution preserved.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to delete the manpower account.");
    } finally {
      setDeletingManpowerPunchId(null);
    }
    window.setTimeout(() => setNotice(""), 7000);
  };

  const toggleManpowerSelection = (punchId, selected) => {
    setSelectedManpowerPunchIds((ids) => selected
      ? ids.includes(punchId) ? ids : [...ids, punchId]
      : ids.filter((id) => id !== punchId));
  };

  const toggleVisibleManpowerSelection = (people, selected) => {
    const visiblePunchIds = new Set(people.map((person) => person.punchId));
    setSelectedManpowerPunchIds((ids) => selected
      ? [...new Set([...ids, ...visiblePunchIds])]
      : ids.filter((id) => !visiblePunchIds.has(id)));
  };

  const deleteSelectedManpowerAccounts = async () => {
    if (!isSuperUser || isDeletingManpowerSelection || deletingManpowerPunchId) return;
    const selectedPeople = manpower.filter((person) => selectedManpowerPunchIds.includes(person.punchId));
    if (!selectedPeople.length) return;
    if (!window.confirm(`Permanently delete ${selectedPeople.length} selected manpower account${selectedPeople.length === 1 ? "" : "s"}? Submitted reports and uploader attribution will be preserved. This cannot be undone.`)) return;

    setIsDeletingManpowerSelection(true);
    const deletedPeople = [];
    const failures = [];
    let preservedReportCount = 0;
    try {
      for (const person of selectedPeople) {
        try {
          const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}`, { method: "DELETE" });
          deletedPeople.push(person);
          preservedReportCount += result.data.preservedReportCount;
        } catch (error) {
          failures.push(`${person.name} (${person.punchId}): ${error instanceof Error ? error.message : "Unable to delete this account."}`);
        }
      }

      const deletedPunchIds = new Set(deletedPeople.map((person) => person.punchId));
      if (deletedPeople.length) {
        setManpower((items) => items.filter((person) => !deletedPunchIds.has(person.punchId)));
        setSelectedManpowerPunchIds((ids) => ids.filter((id) => !deletedPunchIds.has(id)));
        for (const person of deletedPeople) {
          for (const project of person.projectManagerProjects || []) {
            syncProjectManagerAssignment(project.id, null, null);
          }
        }
        if (reportLogPerson && deletedPunchIds.has(reportLogPerson.punchId)) {
          setReportLogPerson(null);
          setEmployeeReports([]);
        }
      }

      const summary = `${deletedPeople.length} account${deletedPeople.length === 1 ? "" : "s"} deleted; ${preservedReportCount} submitted report${preservedReportCount === 1 ? "" : "s"} preserved.`;
      setNotice(failures.length ? `${summary} ${failures.length} failed: ${failures.join(" ")}` : summary);
    } finally {
      setIsDeletingManpowerSelection(false);
    }
    window.setTimeout(() => setNotice(""), 7000);
  };

  const openProjectTransfer = (person) => {
    if (!isAdministrator) return;
    setTransferPerson(person);
    setTransferProjectIds(getPersonProjectIds(person));
    setTransferProjectMode("replace");
    setTransferProjectError("");
  };

  const transferManpower = async (event) => {
    event.preventDefault();
    if (!isAdministrator || !transferPerson || transferringManpowerPunchId) return;
    const projectIds = [...new Set(transferProjectIds.map(Number))];
    const currentProjectIds = getPersonProjectIds(transferPerson).map(Number);
    const nextProjectIds = transferProjectMode === "add"
      ? [...new Set([...currentProjectIds, ...projectIds])]
      : projectIds;
    if (currentProjectIds.length === nextProjectIds.length
      && currentProjectIds.every((projectId) => nextProjectIds.includes(projectId))) {
      setTransferProjectError("No project assignment changes to apply.");
      return;
    }
    setTransferringManpowerPunchId(transferPerson.punchId);
    setTransferProjectError("");
    try {
      const assignmentPath = transferPerson.isProjectManager ? "project-manager-assignments" : "project-assignments";
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(transferPerson.punchId)}/${assignmentPath}`, {
        method: "PUT",
        body: { projectIds: nextProjectIds },
      });
      if (transferPerson.isProjectManager) {
        syncProjectManagerAssignments(
          result.data,
          transferPerson.projectManagerProjects || [],
          result.data.projectManagerProjects || [],
        );
      }
      setManpower((items) => items.map((person) => person.punchId === result.data.punchId
        ? { ...person, ...result.data }
        : person));
      if (result.data.transferLog) setManpowerTransferLog((items) => [result.data.transferLog, ...items].slice(0, 100));
      setNotice(`${result.data.name}'s project assignments updated.`);
      setTransferPerson(null);
    } catch (error) {
      setTransferProjectError(error instanceof Error ? error.message : "Unable to transfer this employee.");
    } finally {
      setTransferringManpowerPunchId(null);
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const openBulkProjectTransfer = () => {
    if (!isAdministrator || !selectedManpowerPunchIds.length || isBulkTransferringManpower || transferringManpowerPunchId) return;
    setBulkTransferProjectIds([]);
    setBulkTransferMode("replace");
    setBulkTransferError("");
    setIsBulkTransferOpen(true);
  };

  const transferSelectedManpower = async (event) => {
    event.preventDefault();
    if (!isAdministrator || isBulkTransferringManpower || transferringManpowerPunchId) return;
    const selectedPeople = manpower.filter((person) => selectedManpowerPunchIds.includes(person.punchId));
    if (!selectedPeople.length) return;

    const selectedProjectIds = [...new Set(bulkTransferProjectIds.map(Number))];
    if (bulkTransferMode === "replace" && selectedProjectIds.length === 0
      && !window.confirm(`Remove all project assignments from ${selectedPeople.length} selected account${selectedPeople.length === 1 ? "" : "s"}?`)) {
      return;
    }
    const accountsToUpdate = selectedPeople.map((person) => {
      const currentProjectIds = getPersonProjectIds(person).map(Number);
      const projectIds = bulkTransferMode === "add"
        ? [...new Set([...currentProjectIds, ...selectedProjectIds])]
        : selectedProjectIds;
      const unchanged = currentProjectIds.length === projectIds.length
        && currentProjectIds.every((projectId) => projectIds.includes(projectId));
      return { person, projectIds, unchanged };
    });
    const unchangedPeople = accountsToUpdate.filter(({ unchanged }) => unchanged).map(({ person }) => person);
    const peopleToUpdate = accountsToUpdate.filter(({ unchanged }) => !unchanged);
    if (!peopleToUpdate.length) {
      setNotice("The selected accounts already have those project assignments.");
      setSelectedManpowerPunchIds([]);
      setIsBulkTransferOpen(false);
      return;
    }

    setIsBulkTransferringManpower(true);
    setBulkTransferError("");
    const updatedPeople = [];
    const failures = [];
    try {
      for (const { person, projectIds } of peopleToUpdate) {
        try {
          const assignmentPath = person.isProjectManager ? "project-manager-assignments" : "project-assignments";
          const result = await apiRequest(`/api/manpower/${encodeURIComponent(person.punchId)}/${assignmentPath}`, {
            method: "PUT",
            body: { projectIds },
          });
          if (person.isProjectManager) {
            syncProjectManagerAssignments(
              result.data,
              person.projectManagerProjects || [],
              result.data.projectManagerProjects || [],
            );
          }
          updatedPeople.push(result.data);
        } catch (error) {
          failures.push(`${person.name} (${person.punchId}): ${error instanceof Error ? error.message : "Unable to update this account."}`);
        }
      }

      const handledPunchIds = new Set([
        ...unchangedPeople.map((person) => person.punchId),
        ...updatedPeople.map((person) => person.punchId),
      ]);
      if (updatedPeople.length) {
        const newLogEntries = updatedPeople.map((person) => person.transferLog).filter(Boolean);
        if (newLogEntries.length) setManpowerTransferLog((items) => [...newLogEntries.reverse(), ...items].slice(0, 100));
        const transferredByPunchId = new Map(updatedPeople.map((person) => [person.punchId, person]));
        setManpower((items) => items.map((person) => {
          const updated = transferredByPunchId.get(person.punchId);
          return updated
            ? { ...person, ...updated }
            : person;
        }));
      }
      setSelectedManpowerPunchIds((ids) => ids.filter((id) => !handledPunchIds.has(id)));
      if (!failures.length) setIsBulkTransferOpen(false);

      const modeLabel = bulkTransferMode === "add" ? "updated" : "reassigned";
      const summary = `${updatedPeople.length} account${updatedPeople.length === 1 ? "" : "s"} ${modeLabel}; ${selectedProjectIds.length} project${selectedProjectIds.length === 1 ? "" : "s"} selected.`;
      setNotice(failures.length ? `${summary} ${failures.length} failed; review the details in the assignment dialog.` : summary);
      setBulkTransferError(failures.length ? `${failures.length} assignment${failures.length === 1 ? "" : "s"} failed: ${failures.join(" ")}` : "");
    } finally {
      setIsBulkTransferringManpower(false);
    }
    window.setTimeout(() => setNotice(""), 7000);
  };

  const openProjectManagerAssignment = (person) => {
    if (!isAdministrator || !person.active || !person.isProjectManager) return;
    const availableProjects = projects.filter((project) =>
      !project.managerPunchId || project.managerPunchId === person.punchId,
    );
    setProjectManagerPerson(person);
    setProjectManagerProjectId(availableProjects[0]?.id || "");
    setProjectManagerError("");
  };

  const assignProjectManager = async (event) => {
    event.preventDefault();
    if (!isAdministrator || !projectManagerPerson || !projectManagerProjectId || assigningProjectManagerPunchId) return;

    setAssigningProjectManagerPunchId(projectManagerPerson.punchId);
    setProjectManagerError("");
    try {
      const result = await apiRequest(`/api/manpower/${encodeURIComponent(projectManagerPerson.punchId)}/project-manager`, {
        method: "PATCH",
        body: { projectId: Number(projectManagerProjectId) },
      });
      setManpower((items) => items.map((person) => person.punchId === result.data.punchId
        ? { ...person, ...result.data }
        : person));
      const assignedProject = projects.find((project) => project.id === projectManagerProjectId);
      syncProjectManagerAssignment(projectManagerProjectId, result.data.punchId, assignedProject?.name || "");
      setNotice(`${result.data.name} assigned as Project Manager for ${assignedProject?.name || "the project"}.`);
      setProjectManagerPerson(null);
    } catch (error) {
      setProjectManagerError(error instanceof Error ? error.message : "Unable to assign this Project Manager.");
    } finally {
      setAssigningProjectManagerPunchId(null);
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const deleteProject = async (project) => {
    if (!isSuperUser) return;
    const reportCount = Number(project.reportCount ?? 0);
    const reportNote = reportCount > 0
      ? ` This project has ${reportCount} report${reportCount === 1 ? "" : "s"} (including archived reports) and cannot be deleted.`
      : " This project has no reports.";
    if (!window.confirm(`Delete "${project.name}"?${reportNote}`)) return;
    try {
      await apiRequest(`/api/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" });
      setProjects((items) => items.filter((item) => item.id !== project.id));
      setManpower((items) => items.map((person) => ({
        ...person,
        projectManagerProjects: (person.projectManagerProjects || []).filter((item) => item.id !== project.id),
        ...(person.projectId === project.id ? { projectId: null, projectName: null } : {}),
      })));
      setProjectFilter((current) => current === project.id ? "all" : current);
      setNotice("Project deleted.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to delete the project.");
    }
    window.setTimeout(() => setNotice(""), 5000);
  };

  const navigate = (page) => {
    if (page === "Manpower" && !isAdministrator) return;
    if ((page === "Reports" || page === "Projects") && !canManageProjectReports) return;
    if (page === "Projects" && !isAdministrator) return;
    if (page === "Settings" && !isSuperUser) return;
    if (page === "Settings") {
      if (activePage !== "Settings") {
        setProfileForm({ displayName: currentUser, currentPassword: "", newPassword: "", confirmPassword: "" });
        setProfileError("");
      }
    } else if (activePage === "Settings") {
      setProfileForm({ displayName: currentUser, currentPassword: "", newPassword: "", confirmPassword: "" });
      setProfileError("");
    }
    setActivePage(page);
    setMobileNavOpen(false);
    setIsProfileMenuOpen(false);
    if (page === "Projects") setProjectFilter("all");
  };

  const openFullReportLog = () => {
    if (!summaryPopover) return;
    if (canManageProjectReports) setActivePage("Reports");
    setProjectFilter(isProjectManager
      ? "all"
      : summaryPopover.kind === "project" ? summaryPopover.projectId : "all");
    setSearch("");
    setDateFromFilter(summaryPopover.kind === "today" ? today : "");
    setDateToFilter(summaryPopover.kind === "today" ? today : "");
    setSummaryPopover(null);
    window.requestAnimationFrame(() => {
      const reportLog = document.getElementById("report-log");
      reportLog?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
    });
  };

  const projectsWithReports = projects;
  const summaryPopoverReports = useMemo(() => {
    if (!summaryPopover || summaryPopover.kind === "projects") return [];
    if (summaryPopover.kind === "today") return reports.filter((report) => report.date === today);
    if (summaryPopover.kind === "project") return reports.filter((report) => report.projectId === summaryPopover.projectId);
    return reports;
  }, [reports, summaryPopover]);
  const summaryPopoverProject = summaryPopover?.kind === "project"
    ? projects.find((project) => project.id === summaryPopover.projectId)
    : null;

  return (
    <div className="app-shell">
      {mobileNavOpen && <button className="mobile-backdrop" aria-label="Close menu" onClick={() => setMobileNavOpen(false)} />}
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); navigate("Overview"); }}>
          <img className="brand-logo" src="/concord-header-mark.png" alt="Concord logo" />
          <span className="brand-name">CSC Feed</span>
        </a>

        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={`nav-item ${activePage === "Overview" ? "nav-active" : ""}`} onClick={() => navigate("Overview")}><LayoutDashboard size={18} /><span>{isAdministrator ? "Overview" : isProjectMember ? "Project report log" : "My report log"}</span>{!isAdministrator && <span className="nav-count">{reports.length}</span>}</button>
          {isAdministrator && <>
            <button className={`nav-item ${activePage === "Reports" ? "nav-active" : ""}`} onClick={() => navigate("Reports")}><FileText size={18} /><span>Reports</span><span className="nav-count">{reports.length}</span></button>
            <button className={`nav-item ${activePage === "Projects" ? "nav-active" : ""}`} onClick={() => navigate("Projects")}><FolderKanban size={18} /><span>Projects</span></button>
          </>}
          {isProjectManager && <button className={`nav-item ${activePage === "Reports" ? "nav-active" : ""}`} onClick={() => navigate("Reports")}><FileText size={18} /><span>Project reports</span><span className="nav-count">{reports.length}</span></button>}
          {isAdministrator && <button className={`nav-item ${activePage === "Manpower" ? "nav-active" : ""}`} onClick={() => navigate("Manpower")}><UsersRound size={18} /><span>Manpower</span><span className="nav-count">{manpower.length}</span></button>}
          {!isAdministrator && <button className={`nav-item ${activePage === "Devices" ? "nav-active" : ""}`} onClick={() => navigate("Devices")}><Laptop size={18} /><span>My Devices & Sessions</span></button>}
          {isSuperUser && <button className={`nav-item ${activePage === "Settings" ? "nav-active" : ""}`} onClick={() => navigate("Settings")}><Settings size={18} /><span>Settings</span></button>}
        </nav>

        {canManageProjectReports && <>
          <div className="nav-label project-nav-label">YOUR PROJECTS {isAdministrator && <button aria-label="Add project" onClick={() => openProjectForm()}><Plus size={15} /></button>}</div>
          <nav className="project-nav" aria-label="Projects">
            <button
              type="button"
              className={`project-nav-item ${projectFilter === "all" ? "project-nav-item-active" : ""}`}
              aria-current={projectFilter === "all" ? "page" : undefined}
              onClick={() => { selectProjectFilter("all"); navigate("Reports"); }}
            >
              <span className="project-nav-all-icon"><FolderKanban size={15} /></span>
              <span className="project-nav-item-name">{isProjectManager || (!isAdministrator && isProjectMember) ? "All assigned projects" : "All projects"}</span>
            </button>
            {projectsWithReports.map((project) => (
              <button
                type="button"
                key={project.id}
                className={`project-nav-item ${String(projectFilter) === String(project.id) ? "project-nav-item-active" : ""}`}
                aria-current={String(projectFilter) === String(project.id) ? "page" : undefined}
                title={project.name}
                onClick={() => { selectProjectFilter(String(project.id)); navigate("Reports"); }}
              >
                <span className={`project-dot dot-${project.color}`} />
                <span className="project-nav-item-name">{project.shortName || project.name}</span>
              </button>
            ))}
            {projectsWithReports.length === 0 && <span className="project-nav-empty">No projects available</span>}
          </nav>
        </>}

        <div className="sidebar-bottom">
          <button className="nav-item support-link" onClick={() => setNotice("Help center integration coming soon.")}><CircleHelp size={18} /><span>Help & support</span></button>
          <div className="sidebar-user">
            <div className="user-avatar">{userInitials}</div>
            <div className="user-details"><strong>{currentUser}</strong><small>{isSuperUser ? "Super User" : isAdministrator ? "Appointed Admin" : user.role === "project_manager" ? "Project Manager" : `Punch ID ${user.punchId}`}</small></div>
            <button className="user-more" aria-label="Sign out" title="Sign out" onClick={requestLogout}><LogOut size={16} /></button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileNavOpen(true)}><Menu size={21} /></button>
          <div className="breadcrumbs">
            <span className={`topbar-page-icon topbar-page-icon-${activePage.toLowerCase()}`} aria-hidden="true">
              {activePage === "Projects" ? <FolderKanban size={17} />
                : activePage === "Manpower" ? <UsersRound size={17} />
                  : activePage === "Devices" ? <Laptop size={17} />
                  : activePage === "Settings" ? <Settings size={17} />
                    : activePage === "Reports" ? <FileText size={17} />
                      : <LayoutDashboard size={17} />}
            </span>
            <span className="breadcrumb-current" aria-current="page">{activePage}</span>
          </div>
          <div className="topbar-actions">
            <span className="secure-label"><ShieldCheck size={15} /> Signed in</span>
            <button
              className={`icon-button page-refresh-button ${isRefreshing ? "page-refreshing" : ""}`}
              type="button"
              aria-label="Refresh current page data"
              aria-keyshortcuts="Control+R Meta+R F5"
              aria-busy={isRefreshing}
              title="Refresh current page data (Ctrl/⌘+R or F5)"
              onClick={refreshCurrentPage}
            ><RefreshCw key={refreshVersion} size={17} /></button>
            <button
              className="icon-button notification-button"
              aria-label="Notifications"
              aria-expanded={isNotificationCenterOpen}
              onClick={() => setIsNotificationCenterOpen((open) => !open)}
            >
              <Bell size={18} />
              {notifications.some((item) => !item.readAt) && <span className="notification-dot" />}
            </button>
            <div className="top-profile-menu" ref={profileMenuRef}>
              <button
                className="top-user"
                type="button"
                aria-label={`Account options for ${currentUser}`}
                aria-haspopup="dialog"
                aria-expanded={isProfileMenuOpen}
                onClick={() => setIsProfileMenuOpen((open) => !open)}
              >
                <span className="user-avatar small-avatar">{userInitials}</span><ChevronDown size={15} />
              </button>
              <AnimatedPresence show={isProfileMenuOpen}>{isProfileMenuOpen && <div className="top-profile-dropdown" role="dialog" aria-label="Account options">
                <div className="top-profile-summary"><strong>{currentUser}</strong><small>{isSuperUser ? "Super User" : isAdministrator ? "Appointed Admin" : user.role === "project_manager" ? "Project Manager" : `Punch ID ${user.punchId}`}</small></div>
                {canManageOwnPassword && <button className="top-profile-action" type="button" onClick={() => openPasswordDialog()}><KeyRound size={16} /> Password &amp; security</button>}
                {isSuperUser && <button className="top-profile-action" type="button" onClick={() => navigate("Settings")}><Settings size={16} /> Account settings</button>}
                <button className="top-profile-logout" type="button" onClick={requestLogout}><LogOut size={16} /> Sign out</button>
              </div>}</AnimatedPresence>
            </div>
          </div>
        </header>

        <div className="page-content">
          <ScreenTransition screenKey={isDataLoading ? "loading" : activePage}>
            {isDataLoading ? (
            <div className="auth-loading" role="status">Loading workspace data…</div>
          ) : activePage === "Manpower" && isAdministrator ? (
            <ManpowerPage
              people={filteredManpower}
              allPeople={manpower}
              total={manpower.length}
              employees={manpower}
              deviceEmployeePunchId={deviceEmployeePunchId}
              currentPunchId={user.punchId}
              onLogout={onLogout}
              activeManpowerTab={activeManpowerTab}
              setActiveManpowerTab={setActiveManpowerTab}
              query={manpowerSearch}
              reportLogPerson={reportLogPerson}
              employeeReports={employeeReports}
              isEmployeeReportsLoading={isEmployeeReportsLoading}
              employeeReportsError={employeeReportsError}
              selectedPunchIds={selectedManpowerPunchIds}
              canEditProjectAssignments={isAdministrator}
              canAddAccounts={isSuperUser}
              canEditAccounts={isSuperUser}
              canManageAccountStatus={isSuperUser}
              canDeleteAccounts={isSuperUser}
              canTransferProjects={isAdministrator}
              canManagePasswords={isAdministrator}
              isDeletingSelection={isDeletingManpowerSelection}
              isBulkTransferring={isBulkTransferringManpower}
              canAssignProjectManagers={isAdministrator}
              canManageAdminRoles={isSuperUser}
              onToggleAdminAccess={toggleAdminAccess}
              isSuperUser={isSuperUser}
              onClearAdminPassword={clearAdminPassword}
              updatingProjectManagerAccessPunchId={updatingProjectManagerAccessPunchId}
              deletingManpowerPunchId={deletingManpowerPunchId}
              transferringManpowerPunchId={transferringManpowerPunchId}
              transferLog={manpowerTransferLog}
              onSearch={setManpowerSearch}
              onToggleSelection={toggleManpowerSelection}
              onToggleVisibleSelection={toggleVisibleManpowerSelection}
              onClearSelection={() => setSelectedManpowerPunchIds([])}
              onBulkDelete={deleteSelectedManpowerAccounts}
              onBulkTransfer={openBulkProjectTransfer}
              onSetPassword={openPasswordDialog}
              onViewPassword={viewManpowerPassword}
              onCopyPunchId={copyManpowerPunchId}
              onAdd={() => openManpowerForm()}
              onEdit={openManpowerForm}
              onToggleActive={toggleManpowerActive}
              onToggleProjectManagerAccess={toggleProjectManagerAccess}
              onDeletePerson={deleteManpowerAccount}
              onTransferPerson={openProjectTransfer}
              onAssignProjectManager={openProjectManagerAssignment}
              onViewReports={openEmployeeReportLog}
              onViewDevices={(person) => {
                setDeviceEmployeePunchId(person.punchId);
                setActiveManpowerTab("devices");
                navigate("Manpower");
              }}
              onOpenReport={setSelectedReport}
            />
          ) : activePage === "Devices" ? (
            <DevicesPage
              isAdministrator={isAdministrator}
              employees={manpower}
              initialEmployeeId={deviceEmployeePunchId}
              currentPunchId={user.punchId}
              onLogout={onLogout}
            />
          ) : activePage === "Settings" && isSuperUser ? (
            <AdminSettingsPage
              profileForm={profileForm}
              setProfileForm={setProfileForm}
              profileError={profileError}
              isSaving={isSavingProfile}
              onSubmit={submitProfileSettings}
              onLogout={onLogout}
              onReset={() => {
                setProfileForm({ displayName: currentUser, currentPassword: "", newPassword: "", confirmPassword: "" });
                setProfileError("");
              }}
            />
          ) : activePage === "Projects" ? (
            <ProjectsPage
              projects={projectsWithReports}
              reports={reports}
              onSelect={(id) => { setProjectFilter(id); navigate("Reports"); }}
              onCreate={() => openProjectForm()}
              onEdit={openProjectForm}
              onRename={renameProject}
              onDelete={deleteProject}
              canCreate={isAdministrator}
              canRename={isAdministrator}
              canManage={isSuperUser}
              canExport={canManageProjectReports}
              onExport={exportProjectReports}
            />
          ) : (
            <>
              <section className="page-heading">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> PROJECT REPORTS</div>
                  {isAdministrator && activePage === "Overview" ? <div className="overview-heading-title">
                    <h1>{timeGreeting}, {greetingName}</h1>
                    <span className="overview-clock"><Clock3 size={15} /><time dateTime={clockNow.toISOString()}>{clockTime}<span> · {clockDate}</span></time></span>
                  </div> : <h1>                  {isProjectManager
                    ? "Project reports"
                    : !isAdministrator ? isProjectMember ? "Project report log" : "My report log" : activePage === "Overview" ? `Good morning, ${greetingName}` : "Reports"}</h1>}
                  <p>{isProjectManager
                    ? "Manage reports in your assigned projects."
                    : !isAdministrator ? isProjectMember ? "Review reports shared with your assigned projects and your own submissions." : "Review your submitted reports, organized by report date." : activePage === "Overview" ? "A clear view of updates across all your projects." : "Browse, filter, and download reports shared by your team."}</p>
                </div>
                {canUploadReports && <button className="button button-primary" onClick={openUpload}><Upload size={17} /> Upload report</button>}
              </section>

              {activePage === "Overview" && <SummaryCards reports={reports} projects={projectsWithReports} onSelect={(kind) => setSummaryPopover({ kind })} />}

              {activePage === "Reports" && canManageProjectReports && <section className="project-report-folder-section" aria-labelledby="project-report-folders-title">
                <div className="section-heading">
                  <div>
                    <h2 id="project-report-folders-title">Project folders</h2>
                    <p>{isProjectManager ? "Your assigned project folders" : "Select a project folder to view its reports"}</p>
                  </div>
                  <div className="project-report-folder-actions">
                    {projectFilter !== "all" && isAdministrator && <button className="text-button" type="button" onClick={() => setProjectFilter("all")}>All project reports <ArrowUpRight size={15} /></button>}
                    {projectsWithReports.length > 0 && reports.length > 0 && <button className="button button-secondary" type="button" disabled={hasInvalidDateRange} title={dateFromFilter || dateToFilter ? `Exports reports from ${dateFromFilter || "any date"} to ${dateToFilter || "any date"}` : "Exports all dates"} aria-label={isProjectManager ? "Export all assigned project reports as a ZIP" : "Export all project reports as a ZIP"} onClick={exportAllProjectReports}>
                      <ArrowDownToLine size={15} />{isProjectManager ? "Export all assigned ZIP" : "Export all ZIP"}
                    </button>}
                  </div>
                </div>
                {projectsWithReports.length ? <div className="project-report-folders">
                  {projectsWithReports.map((project) => {
                    const projectReports = matchingReports.filter((report) => report.projectId === project.id);
                    const trend = getDailyReportTrend(projectReports, dateFromFilter, dateToFilter);
                    const peak = Math.max(1, ...trend.days.map((day) => day.count));
                    const firstDate = trend.days[0]?.date;
                    const lastDate = trend.days[trend.days.length - 1]?.date;
                    return <button
                      className={`project-report-folder ${projectFilter === project.id ? "project-report-folder-active" : ""}`}
                      key={project.id}
                      type="button"
                      aria-pressed={projectFilter === project.id}
                      aria-label={`${project.name}, ${projectReportCounts.get(project.id) || 0} reports, daily average ${trend.average.toFixed(1)}`}
                      onClick={() => setProjectFilter(project.id)}
                    >
                      <span className="project-report-folder-top">
                        <span className={`project-report-folder-icon card-${project.color}`}><Folder size={19} /></span>
                        <span className="project-report-folder-copy"><strong>{project.name}</strong><small>{projectReportCounts.get(project.id) || 0} reports{project.managerName ? ` · Manager: ${project.managerName}` : ""}</small></span>
                      </span>
                      <span className="project-report-folder-trend">
                        <span className="project-report-folder-average"><small>Daily average</small><strong>{trend.average.toFixed(1)}<span> / day</span></strong></span>
                        <span className="project-report-folder-chart" role="img" aria-label={`Daily report counts from ${firstDate ? formatDate(firstDate) : "the selected period"} to ${lastDate ? formatDate(lastDate) : "the selected period"}: ${trend.days.map((day) => `${formatDate(day.date)} ${day.count}`).join(", ") || "no days in range"}`}>
                          {trend.days.map((day) => <span
                            className="project-report-folder-bar"
                            key={day.date}
                            title={`${formatDate(day.date)}: ${day.count} report${day.count === 1 ? "" : "s"}`}
                            style={{ height: `${day.count ? Math.max(8, (day.count / peak) * 100) : 3}%` }}
                          />)}
                        </span>
                        <span className="project-report-folder-chart-dates"><span>{firstDate ? formatDate(firstDate) : "No date range"}</span><span>{lastDate ? formatDate(lastDate) : ""}</span></span>
                      </span>
                    </button>;
                  })}
                </div> : <p className="project-report-folders-empty">Create a project to start organizing reports into folders.</p>}
              </section>}

              <section className="report-section" id="report-log">
                <div className="section-heading">
                  <div>
                    <h2>{!canManageProjectReports ? "Dated report log" : projectFilter === "all" ? "Recent reports" : projects.find((project) => project.id === projectFilter)?.name}</h2>
                    <p>{filteredReports.length} reports {!canManageProjectReports ? isProjectMember ? "shared with your assigned projects" : "in your history" : projectFilter !== "all" ? "in this project" : "across your projects"}</p>
                  </div>
                  {canManageProjectReports && projectFilter !== "all" && projects.find((project) => project.id === projectFilter) && <button className="button button-secondary" type="button" disabled={hasInvalidDateRange} title={dateFromFilter || dateToFilter ? `Exports reports from ${dateFromFilter || "any date"} to ${dateToFilter || "any date"}` : "Exports all dates"} onClick={() => exportProjectReports(projects.find((project) => project.id === projectFilter))}><ArrowDownToLine size={15} /> Export project ZIP</button>}
                  {activePage === "Overview" && isAdministrator && <button className="text-button" onClick={() => navigate("Reports")}>View all reports <ArrowUpRight size={15} /></button>}
                </div>
                {isSuperUser && <div className="report-selection-toolbar">
                  <span>{selectedReportIds.length
                    ? `${selectedReportIds.length} selected across report filters. Press Ctrl+A / ⌘A again or Esc to clear selection.`
                    : `Select reports to permanently clear them and their evidence files. Ctrl+A / ⌘A selects all ${reports.length} active reports; press again or Esc to clear.`}</span>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={toggleSelectAllReports}
                    onDoubleClick={(event) => {
                      event.preventDefault();
                      clearReportSelection();
                    }}
                    disabled={!reports.length || isDeletingReports}
                  >
                    {allReportsSelected ? "Clear selection" : `Select all ${reports.length} reports`}
                  </button>
                  <button type="button" className="button button-danger" onClick={deleteSelectedReports} disabled={!selectedReportIds.length || isDeletingReports}>
                    <Trash2 size={15} />{isDeletingReports ? "Deleting…" : `Delete selected${selectedReportIds.length ? ` (${selectedReportIds.length})` : ""}`}
                  </button>
                </div>}

                <div className="filters">
                  <label className="search-field"><Search size={17} /><input aria-label="Search reports" placeholder="Search reports..." value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></label>
                  {canManageProjectReports && <label className="select-field"><BriefcaseBusiness size={16} /><select aria-label={isProjectManager ? "Filter reports by assigned project" : "Filter by project"} value={projectFilter} onChange={(event) => selectProjectFilter(event.target.value)}>{projectOptions.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select><ChevronDown size={15} /></label>}
                  <label className="date-filter"><CalendarDays size={16} /><span>From</span><input aria-label="Filter reports from date" type="date" value={dateFromFilter} aria-invalid={hasInvalidDateRange} onChange={(event) => setDateFromFilter(event.target.value)} />{dateFromFilter && <button type="button" aria-label="Clear start date" onClick={() => setDateFromFilter("")}><X size={14} /></button>}</label>
                  <label className="date-filter"><CalendarDays size={16} /><span>To</span><input aria-label="Filter reports to date" type="date" value={dateToFilter} aria-invalid={hasInvalidDateRange} onChange={(event) => setDateToFilter(event.target.value)} />{dateToFilter && <button type="button" aria-label="Clear end date" onClick={() => setDateToFilter("")}><X size={14} /></button>}</label>
                  {hasInvalidDateRange && <p className="filter-validation" role="alert">Start date must be on or before end date.</p>}
                </div>

                <div className="mobile-report-cards">
                  {filteredReports.map((report) => <MobileReportCard
                    key={report.id}
                    report={report}
                    project={projects.find((item) => item.id === report.projectId)}
                    isAdministrator={canManageProjectReports}
                    canDelete={isSuperUser}
                    canManage={canEditReports}
                    isSelected={selectedReportIds.includes(report.id)}
                    onOpen={() => setSelectedReport(report)}
                    onShowAttachments={() => setAttachmentReport(report)}
                    onEdit={() => setEditingReport(report)}
                    onDownload={downloadReport}
                    onArchive={archiveReport}
                    onToggleSelection={(selected) => toggleReportSelection(report.id, selected)}
                  />)}
                  {filteredReports.length === 0 && <div className="mobile-report-empty"><FileText size={22} /><strong>{canManageProjectReports || isProjectMember ? "No reports found" : "Your report log is empty"}</strong><span>{canManageProjectReports ? "Try changing your filters or upload a new report." : isProjectMember ? "Reports submitted to your assigned projects will appear here." : "Once you submit a report, it will appear here by date."}</span>{canUploadReports && <button className="button button-secondary" onClick={openUpload}><Plus size={16} /> Upload a report</button>}</div>}
                </div>

                <div className="table-wrap desktop-report-table">
                  <table className="report-history-table">
                    <thead><tr>{isSuperUser && <th><span className="sr-only">Select report</span></th>}<th>REPORT ID</th><th>TITLE</th><th>DESCRIPTION</th><th>PROJECT</th>{canManageProjectReports && <th>UPLOADED BY</th>}<th>DATE</th><th>FILE</th><th><span className="sr-only">Actions</span></th></tr></thead>
                    <tbody>
                      {filteredReports.map((report) => {
                        const project = projects.find((item) => item.id === report.projectId);
                        return <tr
                          className="report-history-row-openable"
                          key={report.id}
                          tabIndex={0}
                          aria-label={`Open report details for ${report.title}`}
                          onClick={(event) => {
                            const target = event.target;
                            if (target instanceof Element && target.closest("button, input, select, textarea, a")) return;
                            setSelectedReport(report);
                          }}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                            event.preventDefault();
                            setSelectedReport(report);
                          }}
                          onDoubleClick={(event) => {
                            const target = event.target;
                            if (target instanceof Element && target.closest("button, input, select, textarea, a")) return;
                            toggleReportSelection(report.id, false);
                          }}
                        >
                          {isSuperUser && <td data-label="Select"><input
                            className="report-selection-checkbox"
                            type="checkbox"
                            aria-label={`Select ${report.title} for permanent deletion`}
                            checked={selectedReportIds.includes(report.id)}
                            onChange={(event) => toggleReportSelection(report.id, event.target.checked)}
                            onDoubleClick={(event) => {
                              event.preventDefault();
                              toggleReportSelection(report.id, false);
                            }}
                          /></td>}
                          <td className="report-id-cell" data-label="Report ID">{report.id}</td>
                          <td className="report-cell" data-label="Title"><span className="file-icon"><FileText size={18} /></span><button className="report-copy report-open" onClick={() => setSelectedReport(report)} aria-label={`View details for ${report.title}`}><strong>{report.title}</strong><small>By {report.user}{report.designation ? ` · ${report.designation}` : ""}</small></button></td>
                          <td className="report-description-cell" data-label="Description"><span>{report.description || "—"}</span></td>
                          <td data-label="Project"><span className={`project-tag tag-${project?.color}`}>{project?.shortName}</span></td>
                          {canManageProjectReports && <td data-label="Uploaded by"><span className="uploader"><span className="mini-avatar">{report.user.split(" ").map((part) => part[0]).join("")}</span>{report.user}</span></td>}
                          <td className="date-cell" data-label="Date"><time dateTime={report.createdAt || report.date}>{formatDate(report.date)}<small className="recorded-time">{formatTime(report.createdAt)}</small></time></td>
                          <td data-label="Files"><button
                            type="button"
                            className="report-files-button"
                            aria-label={`View ${report.files?.length || 1} ${report.files?.length === 1 ? "attachment" : "attachments"} for ${report.title}`}
                            onClick={() => setAttachmentReport(report)}
                          >
                            <span className="file-meta"><span>{report.files?.length > 1 ? `${report.files.length} files` : report.type}</span>{report.files?.length > 1 ? "Multiple" : report.fileSize}</span><ChevronRight className="report-files-button-chevron" size={13} />
                          </button></td>
                          <td className="report-action-cell"><div className="report-actions">
                            <button className="download-button" aria-label={`Details for ${report.title}`} title="Report details" onClick={() => setSelectedReport(report)}><Info size={16} /></button>
                            <button className="download-button" aria-label={`Download PDF and evidence ZIP for ${report.title}`} title="Download PDF and evidence ZIP" onClick={() => downloadReport(report)}><ArrowDownToLine size={17} /></button>
                            {canEditReports && <button className="download-button" aria-label={`Edit ${report.title}`} title="Edit report" onClick={() => setEditingReport(report)}><Pencil size={15} /></button>}
                            {canEditReports && <button className="download-button" aria-label={`Archive ${report.title}`} title="Archive report" onClick={() => archiveReport(report)}><Archive size={16} /></button>}
                          </div></td>
                        </tr>;
                      })}
                      {filteredReports.length === 0 && <tr><td className="empty-state" colSpan={(canManageProjectReports ? 8 : 7) + (isSuperUser ? 1 : 0)}><span className="empty-icon"><File size={20} /></span><strong>{canManageProjectReports || isProjectMember ? "No reports found" : "Your report log is empty"}</strong><span>{canManageProjectReports ? "Try changing your filters or upload a new report." : isProjectMember ? "Reports submitted to your assigned projects will appear here." : "Once you submit a report, it will appear here by date."}</span>{canUploadReports && <button className="button button-secondary" onClick={openUpload}><Plus size={16} /> Upload a report</button>}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="table-footer"><span>Showing <strong>{filteredReports.length}</strong> of <strong>{reports.length}</strong> reports</span><span className="table-footer-note">{canManageProjectReports ? <><UsersRound size={15} /> {isProjectManager ? "Assigned project workspace" : "Shared workspace"}</> : <><ShieldCheck size={15} /> Shared with project members and administrators</>}</span></div>
              </section>

              <div className="integration-note"><ShieldCheck size={17} /><span><strong>One login for every project.</strong> Reports are stored on this server and shared with authenticated project users.</span><button onClick={() => setNotice("Email notifications can be configured by the administrator.")}>Notifications <ArrowUpRight size={14} /></button></div>
            </>
          )}
          </ScreenTransition>
        </div>
      </main>

      {isRefreshing && (
        <div className="refresh-loading-overlay" role="status" aria-live="polite">
          <div className="refresh-loading-card">
            <span className="refresh-spinner" aria-hidden="true">
              {Array.from({ length: 8 }, (_, index) => <span key={index} />)}
            </span>
            <span>Refreshing this page…</span>
          </div>
        </div>
      )}

      {notice && <div className={`toast ${notice.startsWith("Unable to copy Punch ID") ? "toast-error" : ""}`} role={notice.startsWith("Unable to copy Punch ID") ? "alert" : "status"}>{notice.startsWith("Unable to copy Punch ID") ? <Info size={17} /> : <Check size={17} />}<span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")}><X size={16} /></button></div>}

      <AnimatedPresence show={isNotificationCenterOpen}>{isNotificationCenterOpen && <div className="notification-center-presence">
        <button className="notification-center-backdrop" aria-label="Close notification center" onClick={() => setIsNotificationCenterOpen(false)} />
        <aside className="notification-center" aria-label="Notification center">
          <div className="notification-center-heading">
            <div><h2>Notifications</h2><p>{notifications.filter((item) => !item.readAt).length} unread</p></div>
            <button className="icon-button" aria-label="Close notifications" onClick={() => setIsNotificationCenterOpen(false)}><X size={18} /></button>
          </div>
          <button
            type="button"
            className="notification-mark-all"
            onClick={markAllNotificationsRead}
            disabled={!notifications.some((item) => !item.readAt)}
          >Mark all as read</button>
          <div className="notification-center-list">
            {notificationError ? <p className="notification-center-error" role="alert">{notificationError}</p>
              : notifications.length ? notifications.map((notification) => <button
              type="button"
              key={notification.id}
              className={`notification-item ${notification.readAt ? "" : "notification-item-unread"}`}
              onClick={() => openCommentNotification(notification)}
            >
              <span className="notification-item-icon"><FileText size={16} /></span>
              <span className="notification-item-copy">
                <strong>{notification.notificationType === "report"
                  ? `${notification.authorName} uploaded a report`
                  : notification.notificationType === "reaction"
                    ? `${notification.actorName} reacted ${notification.reaction} to your comment`
                    : `${notification.authorName} commented`}</strong>
                <small>{notification.projectName} · {notification.reportTitle}</small>
                <span>{notification.body || "A new report was shared with your project."}</span>
                <time dateTime={notification.createdAt}>{formatDateTime(notification.createdAt)}</time>
              </span>
            </button>) : <div className="notification-center-empty"><Bell size={22} /><strong>No notifications</strong><span>New comments, reactions, and report uploads will appear here.</span></div>}
          </div>
        </aside>
      </div>}</AnimatedPresence>

      <AnimatedPresence show={Boolean(summaryPopover)}>{summaryPopover && <div className="modal-backdrop summary-popover-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSummaryPopover(null); }}>
        <section className="upload-modal summary-popover" role="dialog" aria-modal="true" aria-labelledby="summary-popover-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon">{summaryPopover.kind === "projects" ? <FolderKanban size={19} /> : <FileText size={19} />}</span>
              <div>
                <h2 id="summary-popover-title">{summaryPopover.kind === "projects"
                  ? "Active projects"
                  : summaryPopover.kind === "today"
                    ? "Reports dated today"
                    : summaryPopoverProject?.name || "Total reports"}</h2>
                <p>{summaryPopover.kind === "projects"
                  ? "Choose a project to view its report log."
                  : `${summaryPopoverReports.length} report${summaryPopoverReports.length === 1 ? "" : "s"} in this log`}</p>
              </div>
            </div>
            <button className="icon-button" aria-label="Close smartcard details" onClick={() => setSummaryPopover(null)}><X size={19} /></button>
          </div>
          {summaryPopover.kind === "project" && <button type="button" className="text-button summary-popover-back" onClick={() => setSummaryPopover({ kind: "projects" })}>All active projects</button>}
          <div className="summary-popover-content">
            {summaryPopover.kind === "projects" ? (
              projects.length ? projects.map((project) => {
                const count = reports.filter((report) => report.projectId === project.id).length;
                return <button type="button" className="summary-popover-row" key={project.id} onClick={() => setSummaryPopover({ kind: "project", projectId: project.id })}>
                  <span className={`project-dot dot-${project.color}`} />
                  <span className="summary-popover-row-copy"><strong>{project.name}</strong><small>{count} report{count === 1 ? "" : "s"} in your log</small></span>
                  <ArrowUpRight size={16} />
                </button>;
              }) : <div className="summary-popover-empty"><FolderKanban size={22} /><strong>No active projects</strong><span>There are no active projects to show.</span></div>
            ) : summaryPopoverReports.length ? (
              summaryPopoverReports.map((report) => <button type="button" className="summary-popover-row" key={report.id} onClick={() => setSelectedReport(report)}>
                <CalendarDays size={17} className="summary-popover-row-icon" />
                <span className="summary-popover-row-copy"><strong>{report.title}</strong><small>{formatDate(report.date)} · {formatTime(report.createdAt)} · {report.projectName || projects.find((project) => project.id === report.projectId)?.name || "Project"} · {report.files?.length || 1} file{(report.files?.length || 1) === 1 ? "" : "s"}</small></span>
                <Info size={16} />
              </button>)
            ) : (
              <div className="summary-popover-empty"><FileText size={22} /><strong>{summaryPopover.kind === "projects" ? "No active projects" : "No reports found"}</strong><span>{summaryPopover.kind === "today" ? "There are no reports dated today." : "Reports will appear here after they are submitted."}</span></div>
            )}
          </div>
          <div className="summary-popover-footer">
            <span>{summaryPopover.kind === "projects" ? `${projects.length} active projects` : `${summaryPopoverReports.length} reports`}</span>
            <button type="button" className="button button-primary" onClick={openFullReportLog}>Open full report log</button>
          </div>
        </section>
      </div>}</AnimatedPresence>

      <AnimatedPresence show={isUploadOpen}>{isUploadOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsUploadOpen(false); }}>
        <section className="upload-modal" role="dialog" aria-modal="true" aria-labelledby="upload-title">
          <div className="modal-heading"><div><span className="modal-icon"><Upload size={19} /></span><div><h2 id="upload-title">Upload a report</h2><p>Share a file with everyone on the project.</p></div></div><button className="icon-button" aria-label="Close upload form" onClick={() => setIsUploadOpen(false)}><X size={19} /></button></div>
          <form onSubmit={submitReport}>
            {!isUploadConfirming ? <>
              <label className="form-label">Project <span className="required">*</span>
                <select required value={form.projectId} onChange={(event) => setForm({ ...form, projectId: event.target.value })}><option value="" disabled>Select a project</option>{projectsWithReports.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
              </label>
              <div className="form-grid">
                <label className="form-label">Report date <span className="required">*</span><input type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
                <label className="form-label">Uploaded by<input value={`${currentUser}${user.designation ? ` · ${user.designation}` : ""}`} readOnly /></label>
              </div>
              <label className="form-label">Report title <span className="required">*</span><input required maxLength="100" placeholder="e.g. Weekly site progress report" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
              <label className="form-label">Description <span className="optional">(optional)</span><textarea rows="3" maxLength="500" placeholder="Add a short note about this report..." value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
              <div className="form-label">Attach files <span className="required">*</span>
                <div className={`drop-zone ${selectedFiles.length ? "drop-zone-selected" : ""}`} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addSelectedFiles(event.dataTransfer.files); }}>
                  <span className="drop-icon">{selectedFiles.length ? <Check size={19} /> : <Upload className="lucide-motion" size={19} />}</span>
                  <strong>{selectedFiles.length ? `${selectedFiles.length} file${selectedFiles.length === 1 ? "" : "s"} selected` : "Add documents, spreadsheets, PDFs, or photos"}</strong>
                  <small>{selectedFiles.length
                    ? `${(selectedFiles.reduce((total, file) => total + file.size, 0) / (1024 * 1024)).toFixed(2)} MB total · No file-count or combined-size limit`
                    : `Choose multiple files or drag them here · ${formatUploadLimit(maxUploadBytes)} max per file`}</small>
                  <div className="file-source-actions">
                    <button type="button" className="button button-secondary" onClick={() => fileInput.current?.click()}><FileText size={15} /> Upload files</button>
                    <button type="button" className="button button-secondary" onClick={() => cameraInput.current?.click()}><Camera className="lucide-motion" size={15} /> Take photo</button>
                  </div>
                </div>
                <input ref={fileInput} className="sr-only" aria-label="Upload files from your device" type="file" accept={reportFileAccept} multiple onChange={(event) => { addSelectedFiles(event.target.files); event.target.value = ""; }} />
                <input ref={cameraInput} className="sr-only" aria-label="Take a photo" type="file" accept="image/*" capture="environment" onChange={(event) => { addSelectedFiles(event.target.files); event.target.value = ""; }} />
                {selectedFiles.length > 0 && <div className="selected-files">
                  {selectedFiles.map((file, index) => <div className="selected-file" key={`${file.name}-${file.size}-${file.lastModified}`}>
                    <FileText size={15} />
                    <div><strong>{file.name}</strong><small>{(file.size / (1024 * 1024)).toFixed(2)} MB</small></div>
                    <button type="button" className="icon-button" aria-label={`Remove ${file.name}`} onClick={() => setSelectedFiles((items) => items.filter((_, fileIndex) => fileIndex !== index))}><X size={15} /></button>
                  </div>)}
                </div>}
                {selectedFiles.length > 0 && <FilePreviewCarousel
                  files={selectedFiles}
                  ariaLabel="Selected upload file previews"
                  getFileKey={(file) => `${file.name}-${file.size}-${file.lastModified}`}
                  getFileName={(file) => file.name}
                  renderPreview={(file) => <ReportFilePreview file={file} fileName={file.name} />}
                />}
                {selectedFiles.length > 0 && validateReportFiles(selectedFiles, maxUploadBytes) && <span className="field-error" role="alert">{validateReportFiles(selectedFiles, maxUploadBytes)}</span>}
              </div>
              <div className="modal-footer"><span><ShieldCheck size={15} /> Shared with this project</span><div><button type="button" className="button button-secondary" onClick={() => setIsUploadOpen(false)} disabled={isUploading}>Cancel</button><button type="submit" className="button button-primary" disabled={!selectedFiles.length || Boolean(validateReportFiles(selectedFiles, maxUploadBytes)) || isUploading}><Upload size={16} /> Review upload</button></div></div>
            </> : <section className="upload-confirmation" aria-live="polite">
              <span className="drop-icon"><ShieldCheck size={19} /></span>
              <h3>Confirm report upload</h3>
              <p><strong>{form.title}</strong> will be shared with members of {projects.find((project) => project.id === form.projectId)?.name || "the selected project"}.</p>
              <p>{selectedFiles.length} file{selectedFiles.length === 1 ? "" : "s"} · {(selectedFiles.reduce((total, file) => total + file.size, 0) / (1024 * 1024)).toFixed(2)} MB total</p>
              <div className="upload-confirmation-actions"><button type="button" className="button button-secondary" onClick={() => setIsUploadConfirming(false)} disabled={isUploading}>Back to edit</button><button type="button" className="button button-primary" onClick={confirmReportUpload} disabled={isUploading}><Upload size={16} /> {isUploading ? "Uploading…" : "Confirm and upload"}</button></div>
            </section>}
          </form>
        </section>
      </div>}</AnimatedPresence>

      <AnimatedPresence show={Boolean(selectedReport)}>{selectedReport && <div className="modal-backdrop report-detail-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedReport(null); }}>
        <section className="upload-modal report-detail-modal" role="dialog" aria-modal="true" aria-labelledby="report-detail-title">
          <div className="modal-heading"><div><span className="modal-icon"><FileText size={19} /></span><div><h2 id="report-detail-title">{selectedReport.title}</h2><p>Report details and attachments</p></div></div><div className="report-detail-heading-actions">{canEditReports && <button type="button" className="button button-secondary" onClick={() => setEditingReport(selectedReport)}><Pencil size={15} /> Edit report</button>}<button className="icon-button" aria-label="Close report details" onClick={() => setSelectedReport(null)}><X size={19} /></button></div></div>
          <section className="report-summary-card" aria-label="Report summary">
            <dl className="report-detail-grid">
              <div><dt>Project</dt><dd>{selectedReport.projectName || projects.find((item) => item.id === selectedReport.projectId)?.name || "Project"}</dd></div>
              <div><dt>Report date</dt><dd>{formatDate(selectedReport.date)}<small className="recorded-time">{formatTime(selectedReport.createdAt)}</small></dd></div>
              <div><dt>Uploaded by</dt><dd>{selectedReport.user}{selectedReport.designation && <span> · {selectedReport.designation}</span>}</dd></div>
              <div><dt>Attachments</dt><dd>{selectedReport.files?.length || 1} file{(selectedReport.files?.length || 1) === 1 ? "" : "s"}</dd></div>
              <div className="report-detail-description"><dt>Description</dt><dd>{selectedReport.description || "No description provided."}</dd></div>
            </dl>
            <ReportPackageAction report={selectedReport} onDownload={downloadReport} />
          </section>
          <ReportAttachments report={selectedReport} onDownload={downloadReport} />
          <section className="report-comments" aria-labelledby="report-comments-title">
            <div className="report-comments-heading"><h3 id="report-comments-title">Project comments</h3><span>{reportCommentSearch.trim() ? `${filteredReportComments.length} / ${reportComments.length}` : reportComments.length}</span></div>
            <label className="search-field report-comment-search"><Search size={16} /><input aria-label="Filter comments by word or commenter" placeholder="Filter comments by word or commenter…" value={reportCommentSearch} onChange={(event) => setReportCommentSearch(event.target.value)} /></label>
            {isLoadingReportComments ? <p className="report-comments-status" role="status">Loading comments…</p>
              : reportComments.length ? filteredReportComments.length ? <ol className="report-comments-list">
                {filteredReportComments.map((comment) => <li id={`report-comment-${comment.id}`} key={comment.id}>
                  <div className="report-comment-author"><strong>{comment.authorName}</strong><span>{comment.authorDesignation ? `${comment.authorDesignation} · ` : ""}{new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", hour12: true }).format(new Date(comment.createdAt))}</span></div>
                  <p>{comment.body}</p>
                  <CommentReactionBar
                    comment={comment}
                    updatingReactions={updatingCommentReactions}
                    onToggle={toggleReportCommentReaction}
                  />
                </li>)}
              </ol> : <p className="report-comments-status">No comments match that filter.</p> : !reportCommentsError && <p className="report-comments-status">No comments yet.</p>}
            {reportCommentsError && <p className="field-error" role="alert">{reportCommentsError}</p>}
            {canCommentOnSelectedReport ? <form className="report-comment-form" onSubmit={submitReportComment}>
              <label className="form-label" htmlFor="report-comment">Add a comment</label>
              <textarea id="report-comment" rows="3" maxLength="2000" required value={reportCommentDraft} onChange={(event) => setReportCommentDraft(event.target.value)} placeholder="Write a comment for project members…" />
              <button type="submit" className="button button-primary" disabled={!reportCommentDraft.trim() || isSubmittingReportComment}>{isSubmittingReportComment ? "Posting…" : "Post comment"}</button>
            </form> : <p className="report-comments-status" role="status">You are unassigned to this project. Commenting is disabled and will be regained when an admin assigns you again.</p>}
          </section>
        </section>
      </div>}</AnimatedPresence>
      <AnimatedPresence show={Boolean(attachmentReport)}>{attachmentReport && <ReportFilesDialog
        report={attachmentReport}
        onClose={() => setAttachmentReport(null)}
        onDownload={downloadReport}
      />}</AnimatedPresence>
      <AnimatedPresence show={Boolean(editingReport)}>{editingReport && <ReportEditModal
        key={editingReport.id}
        report={editingReport}
        maxUploadBytes={maxUploadBytes}
        isSaving={isSavingReport}
        onClose={() => setEditingReport(null)}
        onSave={saveReportEdit}
      />}</AnimatedPresence>

      <AnimatedPresence show={isProjectFormOpen}>{isProjectFormOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsProjectFormOpen(false); }}>
        <section className="upload-modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-form-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon"><FolderKanban size={19} /></span>
              <div><h2 id="project-form-title">{editingProject ? "Edit project" : "Add a project"}</h2><p>{editingProject ? "Update this project’s details." : "Create a project for your team’s reports."}</p></div>
            </div>
            <button className="icon-button" aria-label="Close project form" onClick={() => setIsProjectFormOpen(false)}><X size={19} /></button>
          </div>
          <form onSubmit={submitProject}>
            <label className="form-label">Project name <span className="required">*</span>
              <input autoFocus required maxLength="80" placeholder="Enter a project name" value={projectForm.name} onChange={(event) => { setProjectForm({ ...projectForm, name: event.target.value }); setProjectFormError(""); }} />
            </label>
            <label className="form-label">Description <span className="optional">(optional)</span>
              <textarea rows="3" maxLength="240" placeholder="What is this project about?" value={projectForm.description} onChange={(event) => setProjectForm({ ...projectForm, description: event.target.value })} />
            </label>
            <label className="form-label">Project color
              <select value={projectForm.color} onChange={(event) => setProjectForm({ ...projectForm, color: event.target.value })}>
                {projectColors.map((color) => <option key={color} value={color}>{color[0].toUpperCase() + color.slice(1)}</option>)}
              </select>
            </label>
            {isAdministrator ? <label className="form-label">Project Manager <span className="optional">(optional, one per project)</span>
              <select value={projectForm.managerPunchId} onChange={(event) => { setProjectForm({ ...projectForm, managerPunchId: event.target.value }); setProjectFormError(""); }}>
                <option value="">Not assigned</option>
                {manpower
                  .filter((person) => (person.active && person.isProjectManager) || person.punchId === projectForm.managerPunchId)
                  .map((person) => {
                    const managesOther = (person.projectManagerProjects || []).filter((item) => item.id !== editingProject?.id);
                    return <option key={person.punchId} value={person.punchId}>
                      {person.name} ({person.punchId}){managesOther.length ? ` — also manages ${managesOther.map((item) => item.name).join(", ")}` : ""}
                    </option>;
                  })}
              </select>
              {(() => {
                const selected = manpower.find((person) => person.punchId === projectForm.managerPunchId);
                return selected && editingProject?.managerPunchId && editingProject.managerPunchId !== selected.punchId
                  ? <small className="field-hint">{selected.name} will become this project's manager. They will keep their other project assignments.</small>
                    : <small className="field-hint">The Project Manager can upload, edit, archive, and export reports in this project only.</small>;
              })()}
            </label> : editingProject && <p className="field-hint">Project Manager: {editingProject.managerName || "Not assigned"} (only the Super User can change this).</p>}
            {projectFormError && <p className="field-error" role="alert">{projectFormError}</p>}
            <div className="modal-footer">
              <span><ShieldCheck size={15} /> Project members can share reports</span>
              <div>
                <button type="button" className="button button-secondary" onClick={() => setIsProjectFormOpen(false)}>Cancel</button>
                <button type="submit" className="button button-primary"><Check size={16} /> {editingProject ? "Save changes" : "Create project"}</button>
              </div>
            </div>
          </form>
        </section>
      </div>}</AnimatedPresence>

      <AnimatedPresence show={isManpowerFormOpen}>{isManpowerFormOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsManpowerFormOpen(false); }}>
        <section className="upload-modal project-modal" role="dialog" aria-modal="true" aria-labelledby="manpower-form-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon"><UsersRound size={19} /></span>
              <div><h2 id="manpower-form-title">{editingManpower ? "Edit manpower account" : "Add manpower account"}</h2><p>{editingManpower ? "Update account details and project assignments." : "Manage the employee directory using Punch IDs."}</p></div>
            </div>
            <button className="icon-button" aria-label="Close manpower form" onClick={() => setIsManpowerFormOpen(false)}><X size={19} /></button>
          </div>
          <form onSubmit={submitManpower}>
            <label className="form-label">Punch ID <span className="required">*</span>
              <input autoFocus required inputMode="numeric" maxLength="10" placeholder="e.g. 4114" value={manpowerForm.punchId} onChange={(event) => { setManpowerForm({ ...manpowerForm, punchId: event.target.value.replace(/\D/g, "") }); setManpowerFormError(""); }} />
            </label>
            <label className="form-label">Employee name <span className="required">*</span>
              <input required maxLength="120" placeholder="Enter employee name" value={manpowerForm.name} onChange={(event) => setManpowerForm({ ...manpowerForm, name: event.target.value })} />
            </label>
            <label className="form-label">Designation <span className="required">*</span>
              <input required maxLength="100" placeholder="Enter designation" value={manpowerForm.designation} onChange={(event) => setManpowerForm({ ...manpowerForm, designation: event.target.value })} />
            </label>
            {editingManpower && <label className="form-label">Password
              <input
                type="text"
                autoComplete="off"
                readOnly
                value={manpowerFormPassword.loading
                  ? "Loading password…"
                  : manpowerFormPassword.error
                    ? "Not viewable"
                    : editingManpower.passwordSet
                      ? manpowerFormPassword.value ?? ""
                      : manpowerFormPassword.value ?? "No password set yet"}
              />
              {manpowerFormPassword.error && <span className="field-hint" role="status">{manpowerFormPassword.error}</span>}
            </label>}
            {editingManpower && <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setIsManpowerFormOpen(false);
                openPasswordDialog(editingManpower);
              }}
            ><KeyRound size={15} />{editingManpower.passwordSet ? "Set or reset password" : "Set password"}</button>}
            {!editingManpower && isSuperUser && <label className="manpower-admin-toggle">
              <input type="checkbox" checked={manpowerForm.adminAccess} onChange={(event) => setManpowerForm({ ...manpowerForm, adminAccess: event.target.checked })} />
              <span>Grant full Admin access</span>
            </label>}
            {isAdministrator && (!editingManpower || !editingManpower.isProjectManager) && <fieldset className="manager-project-selection" disabled={Boolean(editingManpower && !editingManpower.active)}>
              <legend>Assigned projects</legend>
              <p>Choose every active project this employee can access.</p>
              <ProjectAssignmentPicker
                options={getAssignmentProjectOptions(projects, editingManpower?.employeeProjects)}
                selectedProjectIds={manpowerForm.projectAssignmentIds}
                active={!editingManpower || editingManpower.active}
                onChange={(projectAssignmentIds) => {
                  setManpowerFormError("");
                  setManpowerForm((current) => ({ ...current, projectAssignmentIds }));
                }}
              />
              {editingManpower && !editingManpower.active && <span className="field-hint">Reactivate this account before assigning projects.</span>}
            </fieldset>}
            {editingManpower && isAdministrator && editingManpower.isProjectManager && <fieldset className="manager-project-selection" disabled={!editingManpower.active}>
              <legend>Projects managed</legend>
              <p>Choose one or more active projects. Each project can have one Project Manager.</p>
              {projects.length ? <div className="manager-project-options">
                {projects.map((project) => {
                  const selected = manpowerForm.projectManagerProjectIds.includes(project.id);
                  const assignedElsewhere = Boolean(project.managerPunchId && project.managerPunchId !== editingManpower.punchId);
                  return <label className={`manager-project-option ${assignedElsewhere ? "manager-project-option-disabled" : ""}`} key={project.id}>
                    <input
                      type="checkbox"
                      checked={selected}
                      disabled={assignedElsewhere}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setManpowerFormError("");
                        setManpowerForm((current) => {
                          const selectedIds = new Set(current.projectManagerProjectIds);
                          if (checked) selectedIds.add(project.id);
                          else selectedIds.delete(project.id);
                          return { ...current, projectManagerProjectIds: [...selectedIds] };
                        });
                      }}
                      />
                      <span>{project.name}</span>
                      {assignedElsewhere && <small>Assigned to {project.managerName || "another manager"}</small>}
                    </label>;
                })}
              </div> : <span className="field-hint">There are no active projects.</span>}
              {!editingManpower.active && <span className="field-hint">Reactivate this account before assigning projects.</span>}
            </fieldset>}
            {editingManpower && isAdministrator && editingManpower.isProjectManager && <button
              type="button"
              className="button button-danger"
              disabled={Boolean(updatingProjectManagerAccessPunchId)}
              onClick={async () => {
                if (await toggleProjectManagerAccess(editingManpower)) {
                  setIsManpowerFormOpen(false);
                  setEditingManpower(null);
                }
              }}
            >Remove Project Manager appointment</button>}
            {manpowerFormError && <p className="field-error" role="alert">{manpowerFormError}</p>}
            <div className="modal-footer">
              <span><ShieldCheck size={15} /> Punch ID authentication requires server setup</span>
              <div>
                <button type="button" className="button button-secondary" onClick={() => setIsManpowerFormOpen(false)}>Cancel</button>
                <button type="submit" className="button button-primary"><Check size={16} /> {editingManpower ? "Save changes" : "Add account"}</button>
              </div>
            </div>
          </form>
        </section>
      </div>}</AnimatedPresence>

      <AnimatedPresence show={Boolean(transferPerson)}>{transferPerson && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !transferringManpowerPunchId) setTransferPerson(null); }}>
        <section className="upload-modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-transfer-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon"><ArrowRightLeft size={19} /></span>
              <div><h2 id="project-transfer-title">Update project assignments</h2><p>{transferPerson.name} · Punch ID {transferPerson.punchId}</p></div>
            </div>
            <button className="icon-button" aria-label="Close project transfer" disabled={Boolean(transferringManpowerPunchId)} onClick={() => setTransferPerson(null)}><X size={19} /></button>
          </div>
          <form onSubmit={transferManpower}>
            <fieldset className="project-assignment-mode">
              <legend>Assignment action</legend>
              <label><input type="radio" name="single-project-assignment-mode" checked={transferProjectMode === "replace"} onChange={() => setTransferProjectMode("replace")} /> Replace current assignments</label>
              <label><input type="radio" name="single-project-assignment-mode" checked={transferProjectMode === "add"} onChange={() => setTransferProjectMode("add")} /> Add projects and keep current assignments</label>
            </fieldset>
            <fieldset className="manager-project-selection">
              <legend>Projects</legend>
              <ProjectAssignmentPicker
                options={getAssignmentProjectOptions(projects, getPersonAssignedProjects(transferPerson))}
                selectedProjectIds={transferProjectIds}
                onChange={(projectIds) => {
                  setTransferProjectIds(projectIds);
                  setTransferProjectError("");
                }}
              />
            </fieldset>
            <p className="field-hint">Report history is unchanged. Employee assignment changes are recorded in the transfer log.</p>
            {transferProjectError && <p className="field-error" role="alert">{transferProjectError}</p>}
            <div className="modal-footer">
              <span><ShieldCheck size={15} /> Project assignments do not change report history</span>
              <div>
                <button type="button" className="button button-secondary" disabled={Boolean(transferringManpowerPunchId)} onClick={() => setTransferPerson(null)}>Cancel</button>
                <button type="submit" className="button button-primary" disabled={Boolean(transferringManpowerPunchId)}>
                  <ArrowRightLeft size={16} /> {transferringManpowerPunchId ? "Updating…" : "Save assignments"}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>}</AnimatedPresence>
      <AnimatedPresence show={isBulkTransferOpen}>{isBulkTransferOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isBulkTransferringManpower) setIsBulkTransferOpen(false); }}>
        <section className="upload-modal project-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-project-transfer-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon"><FolderKanban size={19} /></span>
              <div><h2 id="bulk-project-transfer-title">Assign projects to selected accounts</h2><p>{selectedManpowerPunchIds.length} manpower account{selectedManpowerPunchIds.length === 1 ? "" : "s"} selected</p></div>
            </div>
            <button className="icon-button" aria-label="Close bulk project transfer" disabled={isBulkTransferringManpower} onClick={() => setIsBulkTransferOpen(false)}><X size={19} /></button>
          </div>
          <form onSubmit={transferSelectedManpower}>
            <fieldset className="project-assignment-mode">
              <legend>Assignment action</legend>
              <label><input type="radio" name="bulk-project-assignment-mode" checked={bulkTransferMode === "replace"} onChange={() => setBulkTransferMode("replace")} /> Replace current assignments</label>
              <label><input type="radio" name="bulk-project-assignment-mode" checked={bulkTransferMode === "add"} onChange={() => setBulkTransferMode("add")} /> Add projects and keep current assignments</label>
            </fieldset>
            <fieldset className="manager-project-selection">
              <legend>Projects to assign</legend>
              <p>The chosen project set applies to every selected account.</p>
              <ProjectAssignmentPicker
                options={getAssignmentProjectOptions(projects)}
                selectedProjectIds={bulkTransferProjectIds}
                onChange={(projectIds) => {
                  setBulkTransferProjectIds(projectIds);
                  setBulkTransferError("");
                }}
              />
            </fieldset>
            <p className="field-hint">Existing report history is unchanged. Employee assignment changes are recorded in the transfer log.</p>
            {bulkTransferError && <p className="field-error" role="alert">{bulkTransferError}</p>}
            <div className="modal-footer">
              <span><ShieldCheck size={15} /> Same project changes apply to each account</span>
              <div>
                <button type="button" className="button button-secondary" disabled={isBulkTransferringManpower} onClick={() => setIsBulkTransferOpen(false)}>Cancel</button>
                <button type="submit" className="button button-primary" disabled={isBulkTransferringManpower || !selectedManpowerPunchIds.length}>
                  <FolderKanban size={16} /> {isBulkTransferringManpower ? "Updating…" : "Update selected accounts"}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>}</AnimatedPresence>
      <AnimatedPresence show={Boolean(passwordDialog)}>{passwordDialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closePasswordDialog(); }}>
        <section className="upload-modal project-modal" role="dialog" aria-modal="true" aria-labelledby="password-dialog-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon"><KeyRound size={19} /></span>
              <div>
                <h2 id="password-dialog-title">{passwordDialog.kind === "self" ? "Manage sign-in password" : "Set or reset password"}</h2>
                <p>{passwordDialog.kind === "self"
                  ? `Your account · Punch ID ${user.punchId}`
                  : `${passwordDialog.person.name} · Punch ID ${passwordDialog.person.punchId}`}</p>
              </div>
            </div>
            <button type="button" className="icon-button" aria-label="Close password settings" disabled={isSavingManagedPassword} onClick={closePasswordDialog}><X size={19} /></button>
          </div>
          <form onSubmit={submitPasswordDialog}>
            {passwordDialog.kind === "self" && <label className="form-label">Current password <span className="optional">(required if one is already set)</span>
              <input
                type="password"
                autoComplete="current-password"
                autoFocus
                maxLength="72"
                value={passwordForm.currentPassword}
                onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })}
              />
            </label>}
            <label className="form-label">New password <span className="required">*</span>
              <input
                type="password"
                autoComplete="new-password"
                autoFocus={passwordDialog.kind !== "self"}
                minLength="12"
                maxLength="72"
                required
                value={passwordForm.newPassword}
                onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })}
              />
              <span className="field-hint">Use 12 to 72 characters. This password is required at your next sign-in.</span>
            </label>
            <label className="form-label">Confirm new password <span className="required">*</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength="12"
                maxLength="72"
                required
                value={passwordForm.confirmPassword}
                onChange={(event) => setPasswordForm({ ...passwordForm, confirmPassword: event.target.value })}
              />
            </label>
            {passwordDialogError && <p className="field-error" role="alert">{passwordDialogError}</p>}
            <div className="modal-footer">
              <span><ShieldCheck size={15} />{passwordDialog.kind === "self"
                ? "Other sessions are signed out after a change"
                : "This action signs the user out of existing sessions"}</span>
              <div>
                <button type="button" className="button button-secondary" disabled={isSavingManagedPassword} onClick={closePasswordDialog}>Cancel</button>
                <button type="submit" className="button button-primary" disabled={isSavingManagedPassword}>
                  <Check size={16} />{isSavingManagedPassword ? "Saving…" : "Save password"}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>}</AnimatedPresence>
      <AnimatedPresence show={Boolean(passwordDetails)}>{passwordDetails && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPasswordDetails(null); }}>
        <section className="upload-modal project-modal" role="dialog" aria-modal="true" aria-labelledby="password-details-title">
          <div className="modal-heading">
            <div><span className="modal-icon"><Eye size={19} /></span><div><h2 id="password-details-title">Manpower account details</h2><p>{passwordDetails.person.name} · Punch ID {passwordDetails.person.punchId}</p></div></div>
            <button type="button" className="icon-button" aria-label="Close account password details" onClick={() => setPasswordDetails(null)}><X size={19} /></button>
          </div>
          <div className="project-modal-form">
            <label className="form-label">Employee name<input readOnly value={passwordDetails.person.name} /></label>
            <label className="form-label">Punch ID<input readOnly value={passwordDetails.person.punchId} /></label>
            <label className="form-label">Designation<input readOnly value={passwordDetails.person.designation} /></label>
            <label className="form-label">Role<input readOnly value={passwordDetails.person.adminAccess ? "Admin" : passwordDetails.person.isProjectManager ? "Project Manager" : "Employee"} /></label>
            <label className="form-label">Assigned project<input readOnly value={passwordDetails.person.projectName || "Unassigned"} /></label>
            {passwordDetails.person.employeeProjects?.length > 0 && <label className="form-label">Assigned projects<input readOnly value={passwordDetails.person.employeeProjects.map((project) => project.name).join(", ")} /></label>}
            {passwordDetails.person.projectManagerProjects?.length > 0 && <label className="form-label">Projects managed<input readOnly value={passwordDetails.person.projectManagerProjects.map((project) => project.name).join(", ")} /></label>}
            <label className="form-label">Password
              {passwordDetails.loading
                ? <input readOnly value="Loading password…" />
                : passwordDetails.error
                  ? <span className="field-hint" role="status">{passwordDetails.error}</span>
                  : <input readOnly value={passwordDetails.password} />}
            </label>
            <div className="modal-footer"><span><ShieldCheck size={15} /> Only signed-in administrators can view this password</span><button type="button" className="button button-secondary" onClick={() => setPasswordDetails(null)}>Close</button></div>
          </div>
        </section>
      </div>}</AnimatedPresence>
      <AnimatedPresence show={Boolean(projectManagerPerson)}>{projectManagerPerson && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !assigningProjectManagerPunchId) setProjectManagerPerson(null); }}>
        <section className="upload-modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-manager-assignment-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon"><ShieldCheck size={19} /></span>
              <div><h2 id="project-manager-assignment-title">Assign Project Manager</h2><p>{projectManagerPerson.name} · Punch ID {projectManagerPerson.punchId}</p></div>
            </div>
            <button className="icon-button" aria-label="Close Project Manager assignment" disabled={Boolean(assigningProjectManagerPunchId)} onClick={() => setProjectManagerPerson(null)}><X size={19} /></button>
          </div>
          <form onSubmit={assignProjectManager}>
            {(() => {
              const availableProjects = projects.filter((project) =>
                !project.managerPunchId || project.managerPunchId === projectManagerPerson.punchId,
              );
              return availableProjects.length ? <label className="form-label">Available project
                <select autoFocus required value={projectManagerProjectId} onChange={(event) => { setProjectManagerProjectId(event.target.value); setProjectManagerError(""); }}>
                  {availableProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
              </label> : <p className="field-hint">There are no active projects without an assigned Project Manager.</p>;
            })()}
            <p className="field-hint">Only active appointed Project Managers can manage projects. Each project has one manager, and a manager can manage multiple projects.</p>
            {projectManagerError && <p className="field-error" role="alert">{projectManagerError}</p>}
            <div className="modal-footer">
              <span><ShieldCheck size={15} /> Super User assignment</span>
              <div>
                <button type="button" className="button button-secondary" disabled={Boolean(assigningProjectManagerPunchId)} onClick={() => setProjectManagerPerson(null)}>Cancel</button>
                <button type="submit" className="button button-primary" disabled={Boolean(assigningProjectManagerPunchId) || !projectManagerProjectId}>
                  <Check size={16} /> {assigningProjectManagerPunchId ? "Assigning…" : "Assign to project"}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>}</AnimatedPresence>
    </div>
  );
}

function MobileReportCard({ report, project, isAdministrator, canDelete, canManage, isSelected, onOpen, onShowAttachments, onEdit, onDownload, onArchive, onToggleSelection }) {
  const attachments = report.files?.length ? report.files : [report];

  return <article
    className="mobile-report-card"
    onDoubleClick={(event) => {
      const target = event.target;
      if (target instanceof Element && target.closest("button, input, select, textarea, a")) return;
      onToggleSelection(false);
    }}
  >
    {canDelete && <label className="report-selection-control">
      <input
        type="checkbox"
        checked={isSelected}
        onChange={(event) => onToggleSelection(event.target.checked)}
        onDoubleClick={(event) => {
          event.preventDefault();
          onToggleSelection(false);
        }}
      />
      <span>Select for deletion</span>
    </label>}
    <div className="mobile-report-card-heading">
      <div className="mobile-report-card-title">
        <h3>{report.title}</h3>
        <span className={`project-tag tag-${project?.color}`}>{project?.name || report.projectName || "Project"}</span>
      </div>
      <time dateTime={report.createdAt || report.date}>{formatDate(report.date)}<small className="recorded-time">{formatTime(report.createdAt)}</small></time>
    </div>
    <p className="mobile-report-description">{report.description || "No description provided."}</p>
    <p className="mobile-report-uploader"><span>Uploaded by</span><strong>{report.user}{report.designation ? ` · ${report.designation}` : ""}</strong></p>
    <button
      type="button"
      className="mobile-report-attachments mobile-report-attachments-button"
      aria-label={`View ${attachments.length} ${attachments.length === 1 ? "attachment" : "attachments"} for ${report.title}`}
      onClick={onShowAttachments}
    >
      <span className="mobile-report-attachments-heading"><strong>Attachments</strong><span>{attachments.length} {attachments.length === 1 ? "file" : "files"}</span></span>
      <span className="mobile-report-attachments-button-hint">Open file list and preview <ChevronRight size={15} /></span>
    </button>
    <div className="mobile-report-card-actions">
      <button type="button" className="button button-secondary" onClick={onOpen}><Info size={15} /> Details</button>
      <button type="button" className="button button-primary" title="ZIP contains report.pdf and all evidence attachments" aria-label={`Download PDF and evidence ZIP for ${report.title}`} onClick={() => onDownload(report)}><ArrowDownToLine size={15} /> PDF + evidence ZIP</button>
      {canManage && <button type="button" className="download-button" onClick={onEdit} aria-label={`Edit ${report.title}`} title="Edit report"><Pencil size={15} /></button>}
      {canManage && <button type="button" className="download-button" onClick={() => onArchive(report)} aria-label={`Archive ${report.title}`} title="Archive report"><Archive size={16} /></button>}
    </div>
  </article>;
}

function SummaryCards({ reports, projects, onSelect }) {
  const todayReports = reports.filter((report) => report.date === today).length;
  return <section className="summary-grid" aria-label="Workspace summary">
    <button type="button" className="summary-card summary-card-clickable" onClick={() => onSelect("all")} aria-label={`View all ${reports.length} reports`}>
      <span className="summary-icon summary-blue"><FileText size={18} /></span><span className="summary-copy"><small>Total reports</small><strong>{reports.length}</strong><em>Across all projects</em></span><span className="summary-trend">View log <ArrowUpRight size={15} /></span>
    </button>
    <button type="button" className="summary-card summary-card-clickable" onClick={() => onSelect("projects")} aria-label={`Filter reports by one of ${projects.length} active projects`}>
      <span className="summary-icon summary-green"><FolderKanban size={18} /></span><span className="summary-copy"><small>Active projects</small><strong>{projects.length}</strong><em>In your workspace</em></span><span className="summary-trend">Choose project <ArrowUpRight size={15} /></span>
    </button>
    <button type="button" className="summary-card summary-card-clickable" onClick={() => onSelect("today")} aria-label={`View ${todayReports} reports dated today`}>
      <span className="summary-icon summary-purple"><CalendarDays size={18} /></span><span className="summary-copy"><small>Added today</small><strong>{todayReports}</strong><em>New project updates</em></span><span className="summary-trend">View today <ArrowUpRight size={15} /></span>
    </button>
  </section>;
}

function AdminSettingsPage({ profileForm, setProfileForm, profileError, isSaving, onSubmit, onLogout, onReset }) {
  const [backupFile, setBackupFile] = useState(null);
  const [backupPassword, setBackupPassword] = useState("");
  const [backupError, setBackupError] = useState("");
  const [backupNotice, setBackupNotice] = useState("");
  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);

  const downloadBackup = async () => {
    setBackupError("");
    setBackupNotice("");
    setIsDownloadingBackup(true);
    try {
      const response = await fetch("/api/backup/download", { credentials: "include" });
      if (!response.ok) {
        let message = "Unable to download the backup.";
        try {
          const result = await response.json();
          if (typeof result.message === "string") message = result.message;
        } catch {
          // Keep the readable backup error when the API response is not JSON.
        }
        throw new Error(message);
      }

      const archive = await response.blob();
      const contentDisposition = response.headers.get("content-disposition") || "";
      const fileName = /filename="([^"]+)"/i.exec(contentDisposition)?.[1] || "cscfeed-backup.json";
      const downloadUrl = URL.createObjectURL(archive);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setBackupNotice("Backup downloaded. Store it somewhere secure and separate from this server.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Unable to download the backup.");
    } finally {
      setIsDownloadingBackup(false);
    }
  };

  const restoreBackup = async (event) => {
    event.preventDefault();
    setBackupError("");
    setBackupNotice("");
    if (!backupFile) {
      setBackupError("Choose a CSC Feed JSON backup file first.");
      return;
    }
    if (!window.confirm("Restore this backup? This permanently replaces all current application records and uploaded files. Existing sessions will be revoked.")) return;

    setIsRestoringBackup(true);
    try {
      const formData = new FormData();
      formData.append("backup", backupFile);
      formData.append("backupPassword", backupPassword);
      const result = await apiRequest("/api/backup/restore", { method: "POST", body: formData });
      setBackupNotice(result.message);
      setBackupFile(null);
      setBackupPassword("");
      await onLogout();
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Unable to restore the backup.");
    } finally {
      setIsRestoringBackup(false);
    }
  };

  return <section className="admin-settings-page">
    <div className="page-heading">
      <div>
        <div className="eyebrow"><span className="eyebrow-dot" /> ADMINISTRATION</div>
        <h1>Settings</h1>
        <p>Manage your administrator display name and sign-in password.</p>
      </div>
    </div>
    <section className="report-section admin-settings-card" aria-labelledby="admin-account-settings-title">
      <div className="section-heading">
        <div><h2 id="admin-account-settings-title">Administrator account</h2><p>Confirm your current password before saving changes.</p></div>
      </div>
      <form className="admin-settings-form" onSubmit={onSubmit}>
        <label className="form-label">Display name <span className="required">*</span>
          <input autoFocus required minLength="2" maxLength="160" value={profileForm.displayName} onChange={(event) => setProfileForm({ ...profileForm, displayName: event.target.value })} />
        </label>
        <label className="form-label">Current password <span className="required">*</span>
          <input type="password" autoComplete="current-password" required value={profileForm.currentPassword} onChange={(event) => setProfileForm({ ...profileForm, currentPassword: event.target.value })} />
        </label>
        <label className="form-label">New password <span className="optional">(optional, at least 12 characters)</span>
          <input type="password" autoComplete="new-password" minLength="12" maxLength="72" value={profileForm.newPassword} onChange={(event) => setProfileForm({ ...profileForm, newPassword: event.target.value })} />
        </label>
        <label className="form-label">Confirm new password
          <input type="password" autoComplete="new-password" minLength="12" maxLength="72" value={profileForm.confirmPassword} onChange={(event) => setProfileForm({ ...profileForm, confirmPassword: event.target.value })} />
        </label>
        {profileError && <p className="field-error" role="alert">{profileError}</p>}
        <p className="admin-settings-security-note"><ShieldCheck size={16} /> Other signed-in sessions are revoked when you change your password.</p>
        <div className="admin-settings-actions">
          <button type="button" className="button button-secondary" disabled={isSaving} onClick={onReset}>Reset changes</button>
          <button type="submit" className="button button-primary" disabled={isSaving}>{isSaving ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </section>
    <section className="report-section admin-settings-card backup-settings-card" aria-labelledby="backup-settings-title">
      <div className="section-heading">
        <div><h2 id="backup-settings-title">Backup and restore</h2><p>Create a JSON savepoint or restore the application from a backup file.</p></div>
      </div>
      <div className="backup-settings-content">
        <div className="backup-settings-action">
          <div>
            <strong>Download a full backup</strong>
            <p>Includes manpower and admin accounts, projects, reports, credential records, and uploaded files.</p>
          </div>
          <button type="button" className="button button-secondary" disabled={isDownloadingBackup || isRestoringBackup} onClick={downloadBackup}>
            <ArrowDownToLine size={15} />{isDownloadingBackup ? "Preparing…" : "Download backup"}
          </button>
        </div>
        <form className="backup-restore-form" onSubmit={restoreBackup}>
          <label className="form-label">Restore from JSON backup file
            <input type="file" accept=".json,application/json" disabled={isRestoringBackup || isDownloadingBackup} onChange={(event) => setBackupFile(event.target.files?.[0] || null)} />
          </label>
          <label className="form-label">Current Super Admin password
            <input type="password" autoComplete="current-password" required maxLength="72" value={backupPassword} disabled={isRestoringBackup || isDownloadingBackup} onChange={(event) => setBackupPassword(event.target.value)} />
          </label>
          <p className="backup-warning"><ShieldCheck size={16} /> Restore replaces all current application data and uploaded files. The JSON file contains sensitive account and credential data; keep it private. Server secrets such as PASSWORD_ENCRYPTION_KEY are not included. After restoring, you will be signed out and must sign in using the restored account.</p>
          {backupError && <p className="field-error" role="alert">{backupError}</p>}
          {backupNotice && <p className="backup-success" role="status">{backupNotice}</p>}
          <div className="admin-settings-actions">
            <button type="submit" className="button button-danger" disabled={isRestoringBackup || isDownloadingBackup || !backupFile}>
              <Archive size={15} />{isRestoringBackup ? "Restoring…" : "Restore backup"}
            </button>
          </div>
        </form>
      </div>
    </section>
  </section>;
}

function ProjectsPage({ projects: projectList, reports, onSelect, onCreate, onEdit, onRename, onDelete, canCreate, canRename, canManage, canExport, onExport }) {
  const [selectedProjectIds, setSelectedProjectIds] = useState([]);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [projectNameDraft, setProjectNameDraft] = useState("");
  const [savingProjectName, setSavingProjectName] = useState(false);
  const [projectNameError, setProjectNameError] = useState("");
  const clearProjectSelection = useCallback(() => setSelectedProjectIds([]), []);
  const allProjectIds = useMemo(() => projectList.map((project) => String(project.id)), [projectList]);
  const allProjectsSelected = allProjectIds.length > 0 && allProjectIds.every((id) => selectedProjectIds.includes(id));

  useEffect(() => {
    const availableProjectIds = new Set(allProjectIds);
    setSelectedProjectIds((current) => {
      const next = current.filter((id) => availableProjectIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [allProjectIds]);

  useEffect(() => {
    const handleSelectAllProjects = (event) => {
      const selectAllShortcut = (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === "a";
      const clearShortcut = event.key === "Escape"
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && !event.shiftKey;
      if (!selectAllShortcut && !clearShortcut) return;
      if (document.querySelector('[role="dialog"]') || (selectAllShortcut && projectList.length === 0)) return;
      const target = event.target;
      if (target instanceof HTMLElement
        && (target.isContentEditable || target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [role="textbox"]'))) {
        return;
      }

      event.preventDefault();
      if (clearShortcut || allProjectsSelected) clearProjectSelection();
      else setSelectedProjectIds(allProjectIds);
    };

    window.addEventListener("keydown", handleSelectAllProjects);
    return () => window.removeEventListener("keydown", handleSelectAllProjects);
  }, [allProjectIds, allProjectsSelected, clearProjectSelection, projectList]);

  const beginRename = (project) => {
    setEditingProjectId(String(project.id));
    setProjectNameDraft(project.name);
    setProjectNameError("");
  };
  const cancelRename = () => {
    setEditingProjectId(null);
    setProjectNameDraft("");
    setProjectNameError("");
  };
  const saveRename = async (project) => {
    const name = projectNameDraft.trim();
    if (name.length < 2 || name.length > 120) {
      setProjectNameError("Project name must be between 2 and 120 characters.");
      return;
    }
    if (projectList.some((item) => String(item.id) !== String(project.id) && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setProjectNameError("A project with this name already exists.");
      return;
    }
    setSavingProjectName(true);
    setProjectNameError("");
    try {
      await onRename(project, name);
      cancelRename();
    } catch (error) {
      setProjectNameError(error instanceof Error ? error.message : "Unable to rename the project.");
    } finally {
      setSavingProjectName(false);
    }
  };
  const isEditingProject = (project) => editingProjectId === String(project.id);

  return <section className="projects-page">
    <div className="page-heading">
      <div><div className="eyebrow"><span className="eyebrow-dot" /> WORKSPACE</div><h1>Your projects</h1><p>Choose a project to see its reports and updates.</p></div>
      {canCreate && <button className="button button-primary" onClick={onCreate}><Plus size={17} /> New project</button>}
    </div>
    <div className="manpower-selection-toolbar project-selection-toolbar">
      <span><strong>{selectedProjectIds.length}</strong> project{selectedProjectIds.length === 1 ? "" : "s"} selected</span>
      <span className="selection-shortcut-hint">Ctrl+A / ⌘A selects all · press again or Esc to clear</span>
      <button
        type="button"
        className="button button-secondary"
        title="Double-click to deselect all projects"
        disabled={!projectList.length}
        onClick={() => setSelectedProjectIds(allProjectsSelected ? [] : allProjectIds)}
        onDoubleClick={(event) => {
          event.preventDefault();
          clearProjectSelection();
        }}
      >{allProjectsSelected ? "Deselect all" : `Select all ${projectList.length} projects`}</button>
      <button type="button" className="button button-secondary" disabled={!selectedProjectIds.length} onClick={clearProjectSelection}>Clear selection</button>
    </div>
    <div className="report-section project-list-section">
      <div className="table-wrap project-list-table-wrap">
        <table className="project-list-table">
          <thead><tr><th><span className="sr-only">Select project</span></th><th>PROJECT</th><th>DESCRIPTION</th><th>PROJECT MANAGER</th><th>REPORTS</th><th>STATUS</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {projectList.map((project) => {
              const count = Number(project.reportCount ?? reports.filter((report) => report.projectId === project.id).length);
              const openProject = () => onSelect(project.id);
              return <tr
                className={`project-list-row project-tone-${project.color}`}
                key={project.id}
                tabIndex={0}
                aria-label={`Open ${project.name} reports`}
                onClick={openProject}
                onDoubleClick={() => setSelectedProjectIds((current) => current.filter((id) => id !== String(project.id)))}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openProject();
                  }
                }}
              >
                <td><input
                  type="checkbox"
                  className="project-selection-checkbox"
                  aria-label={`Select ${project.name}`}
                  checked={selectedProjectIds.includes(String(project.id))}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => {
                    const projectId = String(project.id);
                    const selected = event.target.checked;
                    setSelectedProjectIds((current) => selected
                      ? [...new Set([...current, projectId])]
                      : current.filter((id) => id !== projectId));
                  }}
                  onDoubleClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setSelectedProjectIds((current) => current.filter((id) => id !== String(project.id)));
                  }}
                /></td>
                <td><div className="project-list-name-cell">
                  <span className={`project-list-icon card-${project.color}`}><FolderKanban size={16} /></span>
                  {isEditingProject(project) ? <>
                    <input
                      className="project-name-input"
                      aria-label={`Project name for ${project.name}`}
                      value={projectNameDraft}
                      maxLength={120}
                      autoFocus
                      disabled={savingProjectName}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setProjectNameDraft(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") { event.preventDefault(); saveRename(project); }
                        if (event.key === "Escape") cancelRename();
                      }}
                    />
                    <button type="button" className="download-button" aria-label="Save project name" title="Save name" disabled={savingProjectName} onClick={(event) => { event.stopPropagation(); saveRename(project); }}><Check size={15} /></button>
                    <button type="button" className="download-button" aria-label="Cancel project rename" title="Cancel" disabled={savingProjectName} onClick={(event) => { event.stopPropagation(); cancelRename(); }}><X size={15} /></button>
                  </> : <>
                    <button type="button" className="project-list-name" onClick={(event) => { event.stopPropagation(); openProject(); }}>{project.name}</button>
                    {canRename && <button type="button" className="download-button project-rename-button" aria-label={`Rename ${project.name}`} title="Rename project" onClick={(event) => { event.stopPropagation(); beginRename(project); }}><Pencil size={14} /></button>}
                  </>}
                  {isEditingProject(project) && projectNameError && <span className="project-name-error" role="alert">{projectNameError}</span>}
                </div></td>
                <td><span className="project-list-description">{project.description || "Construction project"}</span></td>
                <td>{project.managerName || <span className="project-manager-none">Unassigned</span>}</td>
                <td><span className="project-list-count"><FileText size={14} /> {count} {count === 1 ? "report" : "reports"}</span></td>
                <td><span className="project-list-status project-status-active"><span className="trend-dot" /> Active</span></td>
                <td><div className="report-actions project-list-actions">
                  {canExport && <button type="button" className="download-button" aria-label={`Export ${project.name} reports`} title="Export reports ZIP" onClick={(event) => { event.stopPropagation(); onExport(project); }}><ArrowDownToLine size={15} /></button>}
                  {canManage && <>
                    <button type="button" className="download-button" aria-label={`Edit ${project.name}`} title="Edit project" onClick={(event) => { event.stopPropagation(); onEdit(project); }}><Pencil size={15} /></button>
                    <button type="button" className="download-button delete-account-button" aria-label={`Delete ${project.name}`} title="Delete project" onClick={(event) => { event.stopPropagation(); onDelete(project); }}><Trash2 size={15} /></button>
                  </>}
                </div></td>
              </tr>;
            })}
            {projectList.length === 0 && <tr><td className="empty-state" colSpan="7"><span className="empty-icon"><FolderKanban size={20} /></span><strong>No projects yet</strong><span>Create a project to start organizing reports.</span>{canCreate && <button type="button" className="button button-secondary" onClick={onCreate}><Plus size={16} /> New project</button>}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="project-mobile-cards" aria-label="Projects">
        {projectList.map((project) => {
          const count = Number(project.reportCount ?? reports.filter((report) => report.projectId === project.id).length);
          return <article className={`project-mobile-card project-tone-${project.color}`} key={project.id}>
            <div className="project-mobile-card-heading">
              <input
                type="checkbox"
                className="project-selection-checkbox"
                aria-label={`Select ${project.name}`}
                checked={selectedProjectIds.includes(String(project.id))}
                onChange={(event) => {
                  const projectId = String(project.id);
                  setSelectedProjectIds((current) => event.target.checked
                    ? [...new Set([...current, projectId])]
                    : current.filter((id) => id !== projectId));
                }}
                onDoubleClick={(event) => {
                  event.preventDefault();
                  setSelectedProjectIds((current) => current.filter((id) => id !== String(project.id)));
                }}
              />
              <span className={`project-list-icon card-${project.color}`}><FolderKanban size={17} /></span>
              {isEditingProject(project) ? <div className="project-mobile-rename-form">
                <input
                  className="project-name-input"
                  aria-label={`Project name for ${project.name}`}
                  value={projectNameDraft}
                  maxLength={120}
                  disabled={savingProjectName}
                  onChange={(event) => setProjectNameDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); saveRename(project); }
                    if (event.key === "Escape") cancelRename();
                  }}
                />
                <button type="button" className="download-button" aria-label="Save project name" title="Save name" disabled={savingProjectName} onClick={() => saveRename(project)}><Check size={15} /></button>
                <button type="button" className="download-button" aria-label="Cancel project rename" title="Cancel" disabled={savingProjectName} onClick={cancelRename}><X size={15} /></button>
                {projectNameError && <span className="project-name-error" role="alert">{projectNameError}</span>}
              </div> : <>
                <button type="button" className="project-mobile-name" onClick={() => onSelect(project.id)}>
                  <span><strong>{project.name}</strong><small>{project.description || "Construction project"}</small></span>
                </button>
                {canRename && <button type="button" className="download-button project-mobile-rename" aria-label={`Rename ${project.name}`} title="Rename project" onClick={() => beginRename(project)}><Pencil size={14} /></button>}
              </>}
            </div>
            <div className="project-mobile-details">
              <div><small>PROJECT MANAGER</small><span>{project.managerName || "Unassigned"}</span></div>
              <div><small>REPORTS</small><span className="project-list-count"><FileText size={14} /> {count} {count === 1 ? "report" : "reports"}</span></div>
              <div><small>STATUS</small><span className="project-list-status project-status-active"><span className="trend-dot" /> Active</span></div>
            </div>
            {(canExport || canManage) && <div className="project-mobile-actions">
              {canExport && <button type="button" className="download-button" aria-label={`Export ${project.name} reports`} title="Export reports ZIP" onClick={() => onExport(project)}><ArrowDownToLine size={15} /></button>}
              {canManage && <>
                <button type="button" className="download-button" aria-label={`Edit ${project.name}`} title="Edit project" onClick={() => onEdit(project)}><Pencil size={15} /></button>
                <button type="button" className="download-button delete-account-button" aria-label={`Delete ${project.name}`} title="Delete project" onClick={() => onDelete(project)}><Trash2 size={15} /></button>
              </>}
            </div>}
          </article>;
        })}
        {projectList.length === 0 && <div className="project-mobile-empty"><FolderKanban size={21} /><strong>No projects yet</strong><span>Create a project to start organizing reports.</span>{canCreate && <button type="button" className="button button-secondary" onClick={onCreate}><Plus size={16} /> New project</button>}</div>}
      </div>
    </div>
    <div className="projects-help"><ShieldCheck size={17} /><span>The Super User manages employee project assignments from the Manpower directory.</span></div>
  </section>;
}

function ManpowerPage({
  people,
  allPeople,
  total,
  employees,
  deviceEmployeePunchId,
  currentPunchId,
  onLogout,
  activeManpowerTab,
  setActiveManpowerTab,
  query,
  reportLogPerson,
  employeeReports,
  isEmployeeReportsLoading,
  employeeReportsError,
  selectedPunchIds,
  canEditProjectAssignments,
  canAddAccounts,
  canEditAccounts,
  canManageAccountStatus,
  canDeleteAccounts,
  canTransferProjects,
  canManagePasswords,
  isDeletingSelection,
  isBulkTransferring,
  canAssignProjectManagers,
  canManageAdminRoles,
  onToggleAdminAccess,
  isSuperUser,
  onClearAdminPassword,
  updatingProjectManagerAccessPunchId,
  deletingManpowerPunchId,
  transferringManpowerPunchId,
  transferLog,
  onSearch,
  onToggleSelection,
  onToggleVisibleSelection,
  onClearSelection,
  onBulkDelete,
  onBulkTransfer,
  onAdd,
  onEdit,
  onViewPassword,
  onCopyPunchId,
  onToggleActive,
  onToggleProjectManagerAccess,
  onDeletePerson,
  onSetPassword,
  onTransferPerson,
  onAssignProjectManager,
  onViewReports,
  onViewDevices,
  onOpenReport,
}) {
  const [projectManagerProjectsPerson, setProjectManagerProjectsPerson] = useState(null);
  const [trackRecordPersonId, setTrackRecordPersonId] = useState("");
  const [isTrackRecordPopoverOpen, setIsTrackRecordPopoverOpen] = useState(false);
  const [isCompactTrackRecordView, setIsCompactTrackRecordView] = useState(false);
  const [trackRecordSearch, setTrackRecordSearch] = useState("");
  const [trackRecordFromDate, setTrackRecordFromDate] = useState("");
  const [trackRecordToDate, setTrackRecordToDate] = useState("");
  const canSelectAccounts = canDeleteAccounts || canTransferProjects;
  const selectedIds = new Set(selectedPunchIds);
  const allVisibleSelected = people.length > 0 && people.every((person) => selectedIds.has(person.punchId));
  const trackRecordPeople = [
    ...allPeople,
    { punchId: "0000", name: "Super User", designation: "System Administrator" },
  ]
    .filter((person) =>
      `${person.punchId} ${person.name} ${person.designation}`.toLowerCase().includes(trackRecordSearch.trim().toLowerCase()),
    )
    .sort((left, right) => left.name.localeCompare(right.name));
  const selectedTrackRecordPerson = allPeople.find((person) => person.punchId === trackRecordPersonId)
    || (reportLogPerson?.punchId === trackRecordPersonId ? reportLogPerson : null);
  const hasInvalidTrackRecordDates = Boolean(
    trackRecordFromDate && trackRecordToDate && trackRecordFromDate > trackRecordToDate,
  );
  const filteredEmployeeReports = hasInvalidTrackRecordDates ? [] : [...employeeReports]
    .filter((report) =>
      (!trackRecordFromDate || report.date >= trackRecordFromDate)
      && (!trackRecordToDate || report.date <= trackRecordToDate),
    )
    .sort((left, right) => right.date.localeCompare(left.date)
      || (right.createdAt || "").localeCompare(left.createdAt || ""));
  const employeeDailyReportTrend = getDailyReportTrend(
    filteredEmployeeReports,
    trackRecordFromDate,
    trackRecordToDate,
    employeeReports,
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 1050px)");
    const updateCompactTrackRecordView = () => setIsCompactTrackRecordView(mediaQuery.matches);
    updateCompactTrackRecordView();
    mediaQuery.addEventListener("change", updateCompactTrackRecordView);
    return () => mediaQuery.removeEventListener("change", updateCompactTrackRecordView);
  }, []);

  useEffect(() => {
    if (!isTrackRecordPopoverOpen || !isCompactTrackRecordView) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setIsTrackRecordPopoverOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isCompactTrackRecordView, isTrackRecordPopoverOpen]);

  const openTrackRecord = (person) => {
    setActiveManpowerTab("track-record");
    setTrackRecordPersonId(person.punchId);
    setIsTrackRecordPopoverOpen(true);
    onViewReports(person);
  };

  useEffect(() => {
    const handleSelectAllManpower = (event) => {
      const selectAllShortcut = (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === "a";
      const clearShortcut = event.key === "Escape"
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && !event.shiftKey;
      if (!selectAllShortcut && !clearShortcut) return;
      if (activeManpowerTab !== "directory" || !canSelectAccounts || document.querySelector('[role="dialog"]') || (selectAllShortcut && people.length === 0)) return;
      const target = event.target;
      if (target instanceof HTMLElement
        && (target.isContentEditable || target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [role="textbox"]'))) {
        return;
      }

      event.preventDefault();
      if (clearShortcut) onClearSelection();
      else if (allVisibleSelected) onToggleVisibleSelection(people, false);
      else onToggleVisibleSelection(people, true);
    };

    window.addEventListener("keydown", handleSelectAllManpower);
    return () => window.removeEventListener("keydown", handleSelectAllManpower);
  }, [activeManpowerTab, allVisibleSelected, canSelectAccounts, onClearSelection, onToggleVisibleSelection, people]);

  return <section className="manpower-page">
    <div className="page-heading">
      <div>
        <div className="eyebrow"><span className="eyebrow-dot" /> ACCOUNT MANAGEMENT</div>
        <h1>Manpower accounts</h1>
        <p>Manage manpower accounts and Project Manager appointments. Existing Admin accounts retain separate administrator access.</p>
      </div>
      {canAddAccounts && <button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add manpower</button>}
    </div>
    <aside className="admin-rights-note" aria-label="Administrator permissions">
      <ShieldCheck size={17} />
      <span><strong>Admins can view and download all reports, view manpower passwords, create projects, transfer employee assignments, and appoint or assign Project Managers.</strong> They cannot change or remove passwords, edit or delete accounts, edit or delete existing projects, or edit, archive, or delete reports. The Super User alone can set or clear passwords, grant or revoke Admin access, change account details, and open Settings; Admins cannot alter the Super User account. Unassigned employees can view all active projects and submit reports to any of them. Assigned employees can view assigned projects, submit reports, and comment on reports shared with those projects; their existing reports stay in their personal report history after a transfer. Project transfers are recorded below. Appointed admins sign in with Punch ID only when no password is set.</span>
    </aside>
    <div className="manpower-tabs" role="tablist" aria-label="Manpower views">
      <button id="manpower-directory-tab" className={`manpower-tab ${activeManpowerTab === "directory" ? "manpower-tab-active" : ""}`} type="button" role="tab" aria-selected={activeManpowerTab === "directory"} aria-controls="manpower-directory-panel" onClick={() => { setActiveManpowerTab("directory"); setIsTrackRecordPopoverOpen(false); }}>Employee directory</button>
      <button id="manpower-track-record-tab" className={`manpower-tab ${activeManpowerTab === "track-record" ? "manpower-tab-active" : ""}`} type="button" role="tab" aria-selected={activeManpowerTab === "track-record"} aria-controls="manpower-track-record-panel" onClick={() => setActiveManpowerTab("track-record")}>Employee track record</button>
      <button id="manpower-devices-tab" className={`manpower-tab ${activeManpowerTab === "devices" ? "manpower-tab-active" : ""}`} type="button" role="tab" aria-selected={activeManpowerTab === "devices"} aria-controls="manpower-devices-panel" onClick={() => { setActiveManpowerTab("devices"); setIsTrackRecordPopoverOpen(false); }}>Devices &amp; Sessions</button>
    </div>
    {activeManpowerTab === "devices" ? <div id="manpower-devices-panel" role="tabpanel" aria-labelledby="manpower-devices-tab">
      <DevicesPage key={deviceEmployeePunchId} isAdministrator employees={employees} initialEmployeeId={deviceEmployeePunchId} currentPunchId={currentPunchId} onLogout={onLogout} pageTitle="Devices & Sessions" />
    </div> : activeManpowerTab === "directory" ? <div id="manpower-directory-panel" role="tabpanel" aria-labelledby="manpower-directory-tab">
    <section className="report-section" aria-labelledby="manpower-list-heading">
      <div className="section-heading">
        <div><h2 id="manpower-list-heading">Employee directory</h2><p>{people.length} of {total} manpower accounts</p></div>
      </div>
      <div className="filters">
        <label className="search-field manpower-search"><Search size={17} /><input aria-label="Search manpower" placeholder="Search by Punch ID, name, or designation..." value={query} onChange={(event) => onSearch(event.target.value)} /></label>
      </div>
      {canSelectAccounts && <div className="manpower-selection-toolbar">
        <span><strong>{selectedPunchIds.length}</strong> account{selectedPunchIds.length === 1 ? "" : "s"} selected</span>
        <span className="selection-shortcut-hint">Ctrl+A / ⌘A selects visible · press again or Esc to clear</span>
        <button
          type="button"
          className="button button-secondary"
          title="Double-click to deselect all visible accounts"
          disabled={!people.length || isDeletingSelection || isBulkTransferring}
          onClick={() => onToggleVisibleSelection(people, !allVisibleSelected)}
          onDoubleClick={(event) => {
            event.preventDefault();
            onToggleVisibleSelection(people, false);
          }}
        >
          {allVisibleSelected ? "Deselect visible" : "Select visible"}
        </button>
        <button type="button" className="button button-secondary" disabled={!selectedPunchIds.length || isDeletingSelection || isBulkTransferring} onClick={onClearSelection}>Clear selection</button>
        {canTransferProjects && <button type="button" className="button button-secondary" disabled={!selectedPunchIds.length || isDeletingSelection || isBulkTransferring || Boolean(transferringManpowerPunchId)} onClick={onBulkTransfer}>
          <FolderKanban size={15} />{isBulkTransferring ? "Updating…" : "Assign projects"}
        </button>}
        {canDeleteAccounts && <button type="button" className="button button-danger" disabled={!selectedPunchIds.length || isDeletingSelection || isBulkTransferring || Boolean(deletingManpowerPunchId)} onClick={onBulkDelete}>
          <Trash2 size={15} />{isDeletingSelection ? "Deleting…" : "Delete selected"}
        </button>}
      </div>}
      <div className="table-wrap manpower-directory-table-wrap">
        <table className="manpower-table">
          <thead><tr>{canSelectAccounts && <th><span className="sr-only">Select account</span></th>}<th>PUNCH ID</th><th>EMPLOYEE NAME</th><th>DESIGNATION</th><th>ROLE</th><th>ASSIGNED PROJECTS</th><th>PROJECT MANAGER</th>{canManagePasswords && <th>PASSWORD</th>}<th>ACCOUNT</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {people.map((person) => <tr
              key={person.punchId}
              onDoubleClick={(event) => {
                const target = event.target;
                if (target instanceof Element && target.closest("button, input, select, textarea, a")) return;
                onToggleSelection(person.punchId, false);
              }}
            >
              {canSelectAccounts && <td><input
                type="checkbox"
                className="manpower-selection-checkbox"
                aria-label={`Select ${person.name}`}
                checked={selectedIds.has(person.punchId)}
                disabled={isDeletingSelection || isBulkTransferring}
                onChange={(event) => onToggleSelection(person.punchId, event.target.checked)}
                onDoubleClick={(event) => {
                  event.preventDefault();
                  onToggleSelection(person.punchId, false);
                }}
              /></td>}
              <td><div className="manpower-punch-id-cell">
                <span className="punch-id">{person.punchId}</span>
                <button
                  type="button"
                  className="copy-punch-id-button"
                  aria-label={`Copy Punch ID ${person.punchId}`}
                  title="Copy Punch ID"
                  onClick={() => onCopyPunchId(person.punchId)}
                ><Copy size={14} /></button>
              </div></td>
              <td className="manpower-name">{person.name}</td>
              <td>{person.designation}</td>
              <td>{person.adminAccess
                ? <><span>Admin</span>{person.adminBaseRole === "project_manager" && <small className="field-hint">Project Manager retained</small>}</>
                : person.isProjectManager
                  ? <span className="project-manager-badge" title="Appointed Project Manager">Project Manager</span>
                  : <span>Employee</span>}</td>
              <td className="manpower-assigned-projects-cell">
                    {person.employeeProjects?.length
                      ? <div className="manpower-assigned-projects" aria-label={`Projects assigned to ${person.name}`}>
                        {person.employeeProjects.map((project) => <span className="project-manager-badge" key={project.id}>{project.name}</span>)}
                      </div>
                      : person.projectName
                        ? <span className="project-manager-badge">{person.projectName}</span>
                        : <span className="project-manager-none">Unassigned</span>}
              </td>
              <td>
                <div className="project-manager-assignment-cell">
                  {person.projectManagerProjects?.length ? <button
                    type="button"
                    className="project-manager-project-trigger"
                    aria-haspopup="dialog"
                    aria-label={`View assigned projects for ${person.name}`}
                    onClick={() => setProjectManagerProjectsPerson(person)}
                  >
                      {person.projectManagerProjects.length} assigned project{person.projectManagerProjects.length === 1 ? "" : "s"}
                      <ChevronDown size={13} aria-hidden="true" />
                  </button> : canAssignProjectManagers && person.isProjectManager && person.active
                    ? <button type="button" className="text-button project-manager-assign-button" aria-label={`Assign ${person.name}`} onClick={() => onAssignProjectManager(person)}>Assign</button>
                    : canAssignProjectManagers && person.active && !person.adminAccess
                      ? <button
                        type="button"
                        className="text-button project-manager-assign-button"
                        aria-label={`Appoint ${person.name} as Project Manager`}
                        disabled={updatingProjectManagerAccessPunchId !== null}
                        onClick={() => onToggleProjectManagerAccess(person)}
                      >Appoint</button>
                      : <span className="project-manager-none">—</span>}
                </div>
              </td>
              {canManagePasswords && <td><div className="report-actions">
                <span className={`directory-status directory-status-static ${person.passwordSet ? "" : "directory-status-inactive"}`}><span />{person.passwordSet ? "Set" : "Not set"}</span>
                {person.passwordSet && <button type="button" className="download-button" aria-label={`View account details and password for ${person.name}`} title="View account details" onClick={() => onViewPassword(person)}><Eye size={15} /></button>}
                {isSuperUser && <button type="button" className="download-button" aria-label={`${person.passwordSet ? "Reset" : "Set"} password for ${person.name}`} title={`${person.passwordSet ? "Reset" : "Set"} password`} onClick={() => onSetPassword(person)}><KeyRound size={15} /></button>}
                {isSuperUser && person.adminAccess && person.passwordSet && <button type="button" className="download-button delete-account-button" aria-label={`Remove password for ${person.name}`} title="Remove password; allow Punch ID-only sign-in" onClick={() => onClearAdminPassword(person)}><Trash2 size={15} /></button>}
              </div></td>}
              <td>{canManageAccountStatus ? <button type="button" className={`directory-status ${person.active ? "" : "directory-status-inactive"}`} aria-label={`Mark ${person.name} ${person.active ? "inactive" : "active"}`} aria-pressed={person.active} onClick={() => onToggleActive(person)}><span />{person.active ? "Active" : "Inactive"}</button> : <span className={`directory-status directory-status-static ${person.active ? "" : "directory-status-inactive"}`}><span />{person.active ? "Active" : "Inactive"}</span>}</td>
              <td><div className="report-actions">
                <button className="download-button" aria-label={`View ${person.name}'s report log`} title="View report log" onClick={() => openTrackRecord(person)}><FileText size={15} /></button>
                <button className="download-button" aria-label={`View devices and sessions for ${person.name}`} title="Devices & sessions" onClick={() => onViewDevices(person)}><Laptop size={15} /></button>
                {canTransferProjects && <button
                  type="button"
                  className="button button-secondary manpower-transfer-button"
                  aria-label={`Assign projects to ${person.name}`}
                  title="Update project assignments"
                  disabled={transferringManpowerPunchId !== null || isDeletingSelection || isBulkTransferring}
                  onClick={() => onTransferPerson(person)}
                ><ArrowRightLeft size={14} /> Projects</button>}
                {canEditAccounts && <button className="download-button" aria-label={`Edit ${person.name}`} title="Edit account" onClick={() => onEdit(person)}><Pencil size={15} /></button>}
                {canManageAdminRoles && <button
                  type="button"
                  className={`button ${person.adminAccess ? "button-danger" : "button-secondary"} manpower-transfer-button`}
                  disabled={!person.active && !person.adminAccess}
                  onClick={() => onToggleAdminAccess(person)}
                  title={person.adminAccess ? "Revoke Admin and restore previous role" : "Grant full Admin access"}
                >{person.adminAccess ? "Revoke Admin" : "Grant Admin"}</button>}
                {canDeleteAccounts && <button
                  type="button"
                  className="download-button delete-account-button"
                  aria-label={`Delete ${person.adminAccess ? "administrator" : "employee"} ${person.name}`}
                  title={`Delete ${person.adminAccess ? "administrator" : "employee"} account`}
                  disabled={deletingManpowerPunchId !== null || isDeletingSelection || isBulkTransferring}
                  onClick={() => onDeletePerson(person)}
                ><Trash2 size={15} /></button>}
              </div></td>
            </tr>)}
            {people.length === 0 && <tr><td className="empty-state" colSpan={8 + Number(canSelectAccounts) + Number(canManagePasswords)}><span className="empty-icon"><UsersRound size={20} /></span><strong>No manpower found</strong><span>Try a different search or add a manpower account.</span>{canAddAccounts && <button className="button button-secondary" onClick={onAdd}><Plus size={16} /> Add manpower</button>}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="manpower-mobile-cards" aria-label="Manpower accounts">
        {people.map((person) => <article className="manpower-mobile-card" key={person.punchId}>
          <div className="manpower-mobile-card-heading">
            {canSelectAccounts && <input
              type="checkbox"
              className="manpower-selection-checkbox"
              aria-label={`Select ${person.name}`}
              checked={selectedIds.has(person.punchId)}
              disabled={isDeletingSelection || isBulkTransferring}
              onChange={(event) => onToggleSelection(person.punchId, event.target.checked)}
              onDoubleClick={(event) => {
                event.preventDefault();
                onToggleSelection(person.punchId, false);
              }}
            />}
            <span className="manpower-mobile-avatar">{person.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").slice(0, 2)}</span>
            <div className="manpower-mobile-card-person"><strong>{person.name}</strong><small>{person.designation || "No designation"}</small></div>
            <button type="button" className="download-button" aria-label={`View ${person.name}'s report log`} title="View report log" onClick={() => openTrackRecord(person)}><FileText size={15} /></button>
          </div>
          <div className="manpower-mobile-identity">
            <span className="manpower-punch-id-cell"><span className="punch-id">{person.punchId}</span><button
              type="button"
              className="copy-punch-id-button"
              aria-label={`Copy Punch ID ${person.punchId}`}
              title="Copy Punch ID"
              onClick={() => onCopyPunchId(person.punchId)}
            ><Copy size={14} /></button></span>
            {canManageAccountStatus
              ? <button type="button" className={`directory-status ${person.active ? "" : "directory-status-inactive"}`} aria-label={`Mark ${person.name} ${person.active ? "inactive" : "active"}`} aria-pressed={person.active} onClick={() => onToggleActive(person)}><span />{person.active ? "Active" : "Inactive"}</button>
              : <span className={`directory-status directory-status-static ${person.active ? "" : "directory-status-inactive"}`}><span />{person.active ? "Active" : "Inactive"}</span>}
          </div>
          <div className="manpower-mobile-card-details">
            <div><small>ROLE</small><span>{person.adminAccess
              ? <>Admin{person.adminBaseRole === "project_manager" && <span className="field-hint">Project Manager retained</span>}</>
              : person.isProjectManager
                ? <span className="project-manager-badge">Project Manager</span>
                : "Employee"}</span></div>
            <div><small>ASSIGNED PROJECTS</small><span>{person.employeeProjects?.length
              ? <span className="manpower-assigned-projects" aria-label={`Projects assigned to ${person.name}`}>
                {person.employeeProjects.map((project) => <span className="project-manager-badge" key={project.id}>{project.name}</span>)}
              </span>
              : person.projectName
                ? <span className="project-manager-badge">{person.projectName}</span>
                : <span className="project-manager-none">Unassigned</span>}</span></div>
            {canAssignProjectManagers && <div><small>PROJECT MANAGER</small><span className="project-manager-assignment-cell">
              {person.projectManagerProjects?.length ? <button
                type="button"
                className="project-manager-project-trigger"
                aria-haspopup="dialog"
                aria-label={`View assigned projects for ${person.name}`}
                onClick={() => setProjectManagerProjectsPerson(person)}
              >{person.projectManagerProjects.length} assigned project{person.projectManagerProjects.length === 1 ? "" : "s"}<ChevronDown size={13} aria-hidden="true" /></button> : person.isProjectManager && person.active
                ? <button type="button" className="text-button project-manager-assign-button" aria-label={`Assign ${person.name}`} onClick={() => onAssignProjectManager(person)}>Assign</button>
                : person.active && !person.adminAccess
                  ? <button type="button" className="text-button project-manager-assign-button" aria-label={`Appoint ${person.name} as Project Manager`} disabled={updatingProjectManagerAccessPunchId !== null} onClick={() => onToggleProjectManagerAccess(person)}>Appoint</button>
                  : <span className="project-manager-none">—</span>}
            </span></div>}
            {canManagePasswords && <div><small>PASSWORD</small><span className="manpower-mobile-password">
              <span className={`directory-status directory-status-static ${person.passwordSet ? "" : "directory-status-inactive"}`}><span />{person.passwordSet ? "Set" : "Not set"}</span>
              {person.passwordSet && <button type="button" className="download-button" aria-label={`View account details and password for ${person.name}`} title="View account details" onClick={() => onViewPassword(person)}><Eye size={15} /></button>}
              {isSuperUser && <button type="button" className="download-button" aria-label={`${person.passwordSet ? "Reset" : "Set"} password for ${person.name}`} title={`${person.passwordSet ? "Reset" : "Set"} password`} onClick={() => onSetPassword(person)}><KeyRound size={15} /></button>}
              {isSuperUser && person.adminAccess && person.passwordSet && <button type="button" className="download-button delete-account-button" aria-label={`Remove password for ${person.name}`} title="Remove password; allow Punch ID-only sign-in" onClick={() => onClearAdminPassword(person)}><Trash2 size={15} /></button>}
            </span></div>}
          </div>
          <div className="manpower-mobile-account-actions">
            <button type="button" className="button button-secondary manpower-transfer-button" aria-label={`View devices and sessions for ${person.name}`} onClick={() => onViewDevices(person)}><Laptop size={14} /> Devices</button>
            {canTransferProjects && <button type="button" className="button button-secondary manpower-transfer-button" aria-label={`Assign projects to ${person.name}`} title="Update project assignments" disabled={transferringManpowerPunchId !== null || isDeletingSelection || isBulkTransferring} onClick={() => onTransferPerson(person)}><ArrowRightLeft size={14} /> Projects</button>}
            {canEditAccounts && <button type="button" className="button button-secondary manpower-transfer-button" aria-label={`Edit ${person.name}`} onClick={() => onEdit(person)}><Pencil size={14} /> Edit</button>}
            {canManageAdminRoles && <button type="button" className={`button ${person.adminAccess ? "button-danger" : "button-secondary"} manpower-transfer-button`} disabled={!person.active && !person.adminAccess} onClick={() => onToggleAdminAccess(person)} title={person.adminAccess ? "Revoke Admin and restore previous role" : "Grant full Admin access"}>{person.adminAccess ? "Revoke Admin" : "Grant Admin"}</button>}
            {canDeleteAccounts && <button type="button" className="download-button delete-account-button" aria-label={`Delete ${person.adminAccess ? "administrator" : "employee"} ${person.name}`} title={`Delete ${person.adminAccess ? "administrator" : "employee"} account`} disabled={deletingManpowerPunchId !== null || isDeletingSelection || isBulkTransferring} onClick={() => onDeletePerson(person)}><Trash2 size={15} /></button>}
          </div>
        </article>)}
        {people.length === 0 && <div className="manpower-mobile-empty"><UsersRound size={20} /><strong>No manpower found</strong><span>Try a different search or add a manpower account.</span>{canAddAccounts && <button className="button button-secondary" onClick={onAdd}><Plus size={16} /> Add manpower</button>}</div>}
      </div>
      <div className="table-footer"><span>Showing <strong>{people.length}</strong> of <strong>{total}</strong> accounts</span></div>
    </section>
    <section className="report-section" aria-labelledby="manpower-transfer-log-heading">
      <div className="section-heading">
        <div><h2 id="manpower-transfer-log-heading">Recent project transfers</h2><p>Assignment changes for employee accounts</p></div>
      </div>
      {transferLog.length ? <>
        <div className="table-wrap manpower-transfer-table-wrap"><table className="manpower-table">
          <thead><tr><th>DATE</th><th>EMPLOYEE</th><th>PUNCH ID</th><th>FROM</th><th>TO</th><th>UPDATED BY</th></tr></thead>
          <tbody>{transferLog.map((entry) => <tr key={entry.id}>
            <td>{new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", hour12: true }).format(new Date(entry.transferredAt))}</td>
            <td className="manpower-name">{entry.employeeName}</td>
            <td>{entry.employeePunchId}</td>
            <td>{entry.fromProjectName || "Unassigned"}</td>
            <td>{entry.toProjectName || "Unassigned"}</td>
            <td>{entry.transferredByName}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="manpower-transfer-mobile-cards" aria-label="Recent project transfers">
          {transferLog.map((entry) => <article className="manpower-transfer-mobile-card" key={entry.id}>
            <div className="manpower-transfer-mobile-heading">
              <strong>{entry.employeeName}</strong>
              <time dateTime={entry.transferredAt}>{new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", hour12: true }).format(new Date(entry.transferredAt))}</time>
            </div>
            <div className="manpower-transfer-mobile-details">
              <div><small>PUNCH ID</small><span>{entry.employeePunchId}</span></div>
              <div><small>UPDATED BY</small><span>{entry.transferredByName}</span></div>
              <div className="manpower-transfer-mobile-route"><small>PROJECT TRANSFER</small><span><span>{entry.fromProjectName || "Unassigned"}</span><ArrowRightLeft size={14} /><span>{entry.toProjectName || "Unassigned"}</span></span></div>
            </div>
          </article>)}
        </div>
      </> : <p className="empty-state">No project transfers recorded yet.</p>}
    </section>
    </div> : <div id="manpower-track-record-panel" className="employee-track-record-layout" role="tabpanel" aria-labelledby="manpower-track-record-tab">
      <aside className="employee-track-record-sidebar">
        <div className="employee-track-record-sidebar-heading">
          <div><h2>Employees</h2><p>{trackRecordPeople.length} of {allPeople.length + 1} accounts</p></div>
        </div>
        <label className="search-field employee-track-record-search"><Search size={16} /><input
          aria-label="Search employees for track record"
          placeholder="Search employees..."
          value={trackRecordSearch}
          onChange={(event) => setTrackRecordSearch(event.target.value)}
        /></label>
        <div className="employee-track-record-people" aria-label="Employee list">
          {trackRecordPeople.map((person) => <button
            type="button"
            className={`employee-track-record-person ${trackRecordPersonId === person.punchId ? "employee-track-record-person-active" : ""}`}
            key={person.punchId}
            aria-pressed={trackRecordPersonId === person.punchId}
            onClick={() => openTrackRecord(person)}
          >
            <span className="employee-track-record-avatar">{person.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2)}</span>
            <span className="employee-track-record-person-copy"><strong>{person.name}</strong><small>{person.punchId} · {person.designation || "No designation"}</small></span>
          </button>)}
          {trackRecordPeople.length === 0 && <p className="employee-track-record-list-empty">No employees match your search.</p>}
        </div>
      </aside>
      <div
        className={`employee-track-record-popover-layer ${isTrackRecordPopoverOpen ? "employee-track-record-popover-open" : ""}`}
        role={isTrackRecordPopoverOpen && isCompactTrackRecordView ? "dialog" : undefined}
        aria-modal={isTrackRecordPopoverOpen && isCompactTrackRecordView ? "true" : undefined}
        aria-labelledby={isTrackRecordPopoverOpen && isCompactTrackRecordView ? "employee-track-record-heading" : undefined}
        onMouseDown={(event) => {
          if (isCompactTrackRecordView && event.target === event.currentTarget) setIsTrackRecordPopoverOpen(false);
        }}
      >
      <section className="report-section employee-track-record-content" aria-labelledby="employee-track-record-heading">
        <div className="section-heading employee-track-record-heading">
          <div>
            <div className="employee-track-record-title-row">
              <h2 id="employee-track-record-heading">{selectedTrackRecordPerson ? `${selectedTrackRecordPerson.name}'s track record` : "Employee track record"}</h2>
              <button type="button" className="icon-button employee-track-record-close" aria-label="Close employee track record" onClick={() => setIsTrackRecordPopoverOpen(false)}><X size={18} /></button>
            </div>
            <p>{selectedTrackRecordPerson
              ? `${selectedTrackRecordPerson.designation || "Employee"} · ${filteredEmployeeReports.length} of ${employeeReports.length} reports`
              : "Select an employee to view their dated reports"}</p>
          </div>
          {selectedTrackRecordPerson && <div className="employee-track-record-summary" aria-label="Daily average report summary">
            <div><small>DAILY AVERAGE</small><strong>{isEmployeeReportsLoading || employeeReportsError || hasInvalidTrackRecordDates
              ? "—"
              : employeeDailyReportTrend.average.toFixed(2)}<span> reports/day</span></strong></div>
            <span>{hasInvalidTrackRecordDates
              ? "Check date range"
              : `${employeeDailyReportTrend.reportCount} report${employeeDailyReportTrend.reportCount === 1 ? "" : "s"} across ${employeeDailyReportTrend.totalDays} day${employeeDailyReportTrend.totalDays === 1 ? "" : "s"}`}</span>
          </div>}
        </div>
        {selectedTrackRecordPerson && <>
          <div className="filters employee-track-record-filters">
            <label className="date-filter"><CalendarDays size={16} /><span>From</span><input
              aria-label="Filter employee reports from date"
              type="date"
              value={trackRecordFromDate}
              aria-invalid={hasInvalidTrackRecordDates}
              onChange={(event) => setTrackRecordFromDate(event.target.value)}
            />{trackRecordFromDate && <button type="button" aria-label="Clear employee report start date" onClick={() => setTrackRecordFromDate("")}><X size={14} /></button>}</label>
            <label className="date-filter"><CalendarDays size={16} /><span>To</span><input
              aria-label="Filter employee reports to date"
              type="date"
              value={trackRecordToDate}
              aria-invalid={hasInvalidTrackRecordDates}
              onChange={(event) => setTrackRecordToDate(event.target.value)}
            />{trackRecordToDate && <button type="button" aria-label="Clear employee report end date" onClick={() => setTrackRecordToDate("")}><X size={14} /></button>}</label>
            {(trackRecordFromDate || trackRecordToDate) && <button type="button" className="text-button employee-track-record-clear-dates" onClick={() => { setTrackRecordFromDate(""); setTrackRecordToDate(""); }}>Clear dates</button>}
            {hasInvalidTrackRecordDates && <p className="filter-validation" role="alert">Start date must be on or before end date.</p>}
          </div>
          {isEmployeeReportsLoading ? <div className="file-preview-message" role="status">Loading report history…</div>
            : employeeReportsError ? <p className="field-error employee-track-record-error" role="alert">{employeeReportsError}</p>
              : filteredEmployeeReports.length ? <>
                <div className="table-wrap employee-track-record-table">
                  <table>
                    <thead><tr><th>DATE</th><th>REPORT</th><th>DESCRIPTION</th><th>PROJECT</th><th>FILES</th><th><span className="sr-only">Actions</span></th></tr></thead>
                    <tbody>{filteredEmployeeReports.map((report) => <tr key={report.id}>
                      <td className="date-cell" data-label="Date"><time dateTime={report.createdAt || report.date}>{formatDate(report.date)}<small className="recorded-time">{formatTime(report.createdAt)}</small></time></td>
                      <td data-label="Report"><button type="button" className="employee-track-record-table-title" onClick={() => onOpenReport(report)}>{report.title}</button></td>
                      <td className="employee-track-record-table-description" data-label="Description">{report.description || "—"}</td>
                      <td data-label="Project"><span className="employee-track-record-project"><BriefcaseBusiness size={14} />{report.projectName || "Project"}</span></td>
                      <td data-label="Files">{report.files?.length || 1}</td>
                      <td className="report-action-cell"><button
                        type="button"
                        className="button button-secondary employee-track-record-view-report"
                        aria-label={`View report details for ${report.title}`}
                        aria-haspopup="dialog"
                        onClick={() => onOpenReport(report)}
                      ><Eye size={14} /> View</button></td>
                    </tr>)}</tbody>
                  </table>
                </div>
                <div className="employee-track-record-mobile-cards">
                  {filteredEmployeeReports.map((report) => <article className="employee-track-record-report" key={report.id}>
                    <div className="employee-track-record-report-date"><CalendarDays size={16} /><time dateTime={report.createdAt || report.date}>{formatDate(report.date)}<small>{formatTime(report.createdAt)}</small></time></div>
                    <button type="button" className="employee-track-record-report-title" onClick={() => onOpenReport(report)}>
                      <strong>{report.title}</strong><small>{report.description || "View report details"}</small>
                    </button>
                    <span className="employee-track-record-project"><BriefcaseBusiness size={14} />{report.projectName || "Project"}</span>
                    <div className="employee-track-record-report-actions">
                      <span>{report.files?.length || 1} file{(report.files?.length || 1) === 1 ? "" : "s"}</span>
                      <button
                        type="button"
                        className="button button-secondary employee-track-record-view-report"
                        aria-label={`View report details for ${report.title}`}
                        aria-haspopup="dialog"
                        onClick={() => onOpenReport(report)}
                      ><Eye size={14} /> View report</button>
                    </div>
                  </article>)}
                </div>
              </> : <div className="employee-report-log-empty"><FileText size={21} /><strong>{employeeReports.length ? "No reports in this date range" : "No active reports"}</strong><span>{employeeReports.length ? "Try changing the calendar filters." : "This employee has no active reports in the current workspace."}</span></div>}
        </>}
      </section>
      </div>
    </div>}
    {createPortal(
      <AnimatedPresence show={Boolean(projectManagerProjectsPerson)}>{projectManagerProjectsPerson && <div
        className="modal-backdrop assigned-projects-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setProjectManagerProjectsPerson(null);
        }}
      >
        <section className="upload-modal assigned-projects-popover" role="dialog" aria-modal="true" aria-labelledby="assigned-projects-title">
          <div className="modal-heading">
            <div>
              <span className="modal-icon"><FolderKanban size={19} /></span>
              <div>
                <h2 id="assigned-projects-title">Assigned projects</h2>
                <p>{projectManagerProjectsPerson.name} · Punch ID {projectManagerProjectsPerson.punchId}</p>
              </div>
            </div>
            <button type="button" className="icon-button" aria-label="Close assigned projects" onClick={() => setProjectManagerProjectsPerson(null)}><X size={19} /></button>
          </div>
          <div className="assigned-project-list">
            {projectManagerProjectsPerson.projectManagerProjects.map((project) => <div className="assigned-project-item" key={project.id}>
              <FolderKanban size={16} aria-hidden="true" />
              <span>{project.name}</span>
            </div>)}
          </div>
          <div className="modal-footer">
            <span>{projectManagerProjectsPerson.projectManagerProjects.length} assigned project{projectManagerProjectsPerson.projectManagerProjects.length === 1 ? "" : "s"}</span>
            <div>
              {canAssignProjectManagers && projectManagerProjectsPerson.isProjectManager && projectManagerProjectsPerson.active && <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  const person = projectManagerProjectsPerson;
                  setProjectManagerProjectsPerson(null);
                  onAssignProjectManager(person);
                }}
              ><Plus size={15} /> Add project</button>}
              <button type="button" className="button button-primary" onClick={() => setProjectManagerProjectsPerson(null)}>Close</button>
            </div>
          </div>
        </section>
      </div>}</AnimatedPresence>,
      document.body,
    )}
  </section>;
}

createRoot(document.getElementById("root")).render(<App />);
