import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Upload, Download, Lock, AlertTriangle, Eye, X, ShieldCheck } from "lucide-react";
import { apiRequest, ApiError, downloadProtectedFile, getAuthToken } from "../lib/api";
import { ASSETS, type PatientView, type UserProfile, type VaultDocument } from "../lib/types";

interface LabVaultViewProps {
  user: UserProfile;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

const CONTROL_CLASS =
  "px-3 py-2.5 text-sm bg-[#F8FAFB] dark:bg-[#091215] text-[#0F1D21] dark:text-[#ECF3F4] placeholder:text-[#64767C] border border-[#DDE3E6] dark:border-[#22363B] rounded-lg focus:outline-none focus:border-[#0B5E56] dark:focus:border-[#14B8A6] transition-colors";

export default function LabVaultView({ user, onNotify }: LabVaultViewProps) {
  const [docs, setDocs] = useState<VaultDocument[]>([]);
  const [patients, setPatients] = useState<PatientView[]>([]);
  const [loading, setLoading] = useState(true);

  const [patientId, setPatientId] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<VaultDocument["category"]>("Lab Report");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  // In-app decrypted preview state
  const [previewDoc, setPreviewDoc] = useState<VaultDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const canUpload = user.role === "DOCTOR" || user.role === "NURSE_LAB_TECH";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ documents: VaultDocument[] }>("/api/documents");
      setDocs(res.documents);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Failed to load vault", "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
    if (user.role !== "PATIENT") {
      apiRequest<{ items: PatientView[] }>("/api/patients")
        .then((res) => {
          setPatients(res.items);
          if (res.items[0]) setPatientId(res.items[0].patientId);
        })
        .catch(() => {});
    }
  }, [load, user.role]);

  // Revoke object URL whenever preview changes or unmounts
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewDoc(null);
    setPreviewError(null);
  };

  const handlePreview = async (doc: VaultDocument) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewDoc(doc);
    setPreviewUrl(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const token = getAuthToken();
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const res = await fetch(`/api/documents/${doc.docId}/download`, { headers });
      if (!res.ok) {
        let msg = "Could not decrypt document for preview.";
        try {
          const data = await res.json();
          msg = data.message || msg;
        } catch {
          // ignore non-JSON body
        }
        throw new Error(msg);
      }
      const rawBlob = await res.blob();
      const typedBlob =
        rawBlob.type && rawBlob.type !== "application/octet-stream"
          ? rawBlob
          : new Blob([rawBlob], { type: doc.mimeType });
      const objectUrl = URL.createObjectURL(typedBlob);
      setPreviewUrl(objectUrl);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Preview decryption failed.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || !patientId) return;
    setUploadErr(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("patientId", patientId);
      fd.append("title", title);
      fd.append("category", category);

      await apiRequest("/api/documents/upload", {
        method: "POST",
        body: fd,
      });
      onNotify("Document passed magic-byte inspection and stored with AES-256-GCM encryption.");
      setTitle("");
      setFile(null);
      const input = document.getElementById("vault-file-input") as HTMLInputElement | null;
      if (input) input.value = "";
      void load();
    } catch (err) {
      setUploadErr(err instanceof ApiError ? err.message : "Upload rejected.");
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc: VaultDocument) => {
    try {
      await downloadProtectedFile(`/api/documents/${doc.docId}/download`, doc.originalFilename);
      onNotify(`Decrypted & downloaded ${doc.originalFilename}.`);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : "Download failed", "error");
    }
  };

  return (
    <div className="space-y-6 animate-panel">
      {/* Futuristic Encrypted Vault Banner */}
      <div className="relative rounded-2xl overflow-hidden border border-[#DDE3E6] dark:border-[#1A2B2F] bg-[#070E10] min-h-[188px] flex items-end">
        <img
          src={ASSETS.labVault}
          alt="Encrypted frosted emerald glass and dark anodized aluminum monolith representing the AES-256-GCM clinical vault"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070E10]/95 via-[#070E10]/70 to-transparent" />
        <div className="relative z-10 p-6 sm:p-8 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-[#2DD4BF]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Zero-Trust File Guard · AES-256-GCM Envelope Vault</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight mt-1.5">
            Lab Report Vault
          </h1>
          <p className="text-sm text-white/80 mt-1.5 leading-relaxed">
            Every PDF, JPEG, and PNG (up to 10 MB) is validated by raw header bytes, encrypted with a per-file Data Encryption Key at rest, and decryptable for instant in-app inspection.
          </p>
        </div>
      </div>

      {/* Upload Form */}
      {canUpload && (
        <form
          onSubmit={handleUpload}
          className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-[#0F1D21] dark:text-[#ECF3F4]">
            <Upload className="w-4 h-4 text-[#0B5E56] dark:text-[#14B8A6]" />
            <span>Upload Encrypted Clinical Document</span>
          </div>

          {uploadErr && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] text-xs text-[#B91C1C] dark:text-[#FCA5A5] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{uploadErr}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
            <select
              required
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className={`md:col-span-3 ${CONTROL_CLASS}`}
            >
              {patients.map((p) => (
                <option key={p.patientId} value={p.patientId}>
                  {p.fullName} ({p.patientId})
                </option>
              ))}
            </select>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document title (e.g. Lipid Panel May 2026)"
              className={`md:col-span-4 ${CONTROL_CLASS}`}
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as VaultDocument["category"])}
              className={`md:col-span-2 ${CONTROL_CLASS}`}
            >
              <option value="Lab Report">Lab Report</option>
              <option value="Pathology">Pathology</option>
              <option value="Imaging Summary">Imaging Summary</option>
              <option value="Discharge Note">Discharge Note</option>
              <option value="Prescription Scan">Prescription Scan</option>
            </select>
            <input
              id="vault-file-input"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              required
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="md:col-span-3 text-xs text-[#43555B] dark:text-[#94A8AE] file:mr-2.5 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#E6F2F0] dark:file:bg-[#0D2E2B] file:text-[#0B5E56] dark:file:text-[#2DD4BF] hover:file:bg-[#D1E8E4] dark:hover:file:bg-[#123D39] cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#64767C] dark:text-[#7E949A]">
              Accepted magic headers:{" "}
              <span className="font-mono text-[#0B5E56] dark:text-[#2DD4BF]">%PDF-</span> ·{" "}
              <span className="font-mono text-[#0B5E56] dark:text-[#2DD4BF]">FF D8 FF</span> ·{" "}
              <span className="font-mono text-[#0B5E56] dark:text-[#2DD4BF]">89 50 4E 47</span>{" "}
              (spoofed files return HTTP 415).
            </p>
            <button
              type="submit"
              disabled={uploading || !file}
              className="px-5 py-2 text-sm font-semibold whitespace-nowrap shrink-0 text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] disabled:opacity-50 rounded-lg cursor-pointer transition-colors"
            >
              {uploading ? "Inspecting & Encrypting..." : "Encrypt & Store"}
            </button>
          </div>
        </form>
      )}

      {/* Vault Table */}
      <div className="bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E9EEF0] dark:border-[#1A2B2F] text-[11px] font-semibold text-[#64767C] dark:text-[#7E949A] bg-[#F6F8F9] dark:bg-[#091215]">
                <th className="py-3.5 px-5">Document Title</th>
                <th className="py-3.5 px-5">Patient ID</th>
                <th className="py-3.5 px-5">Category · Format</th>
                <th className="py-3.5 px-5">Size</th>
                <th className="py-3.5 px-5">SHA-256 Digest</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9EEF0] dark:divide-[#162529] text-sm">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-10 text-center text-[#64767C] dark:text-[#7E949A]"
                  >
                    Loading encrypted documents...
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-12 text-center text-[#64767C] dark:text-[#7E949A]"
                  >
                    No encrypted lab reports in vault yet.
                  </td>
                </tr>
              ) : (
                docs.map((d) => (
                  <tr
                    key={d.docId}
                    className="hover:bg-[#F6F8F9]/80 dark:hover:bg-[#101F23] transition-colors"
                  >
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-[#0F1D21] dark:text-[#ECF3F4] flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-[#0B5E56] dark:text-[#14B8A6] shrink-0" />
                        {d.title}
                      </p>
                      <p className="text-xs text-[#64767C] dark:text-[#7E949A] mt-0.5">
                        {d.originalFilename} · {d.uploadedByName} · {d.uploadedAt.slice(0, 10)}
                      </p>
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs text-[#0B5E56] dark:text-[#2DD4BF] tabular-nums whitespace-nowrap">
                      {d.patientId}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-[#43555B] dark:text-[#C7D6DA] whitespace-nowrap">
                      {d.category} ·{" "}
                      <span className="font-mono">
                        {(d.mimeType.split("/")[1] || "FILE").toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs text-[#43555B] dark:text-[#C7D6DA] tabular-nums whitespace-nowrap">
                      {(d.sizeBytes / 1024).toFixed(1)} KB
                    </td>
                    <td className="py-3.5 px-5 font-mono text-[11px] text-[#64767C] dark:text-[#7E949A] tabular-nums">
                      {d.sha256Digest.slice(0, 16)}…
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handlePreview(d)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F1D21] dark:text-[#ECF3F4] hover:text-[#0B5E56] dark:hover:text-[#2DD4BF] cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownload(d)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B5E56] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* In-App Decrypted Document Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#04090A]/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewDoc.title}`}
        >
          <div className="w-full max-w-4xl h-[85vh] flex flex-col bg-white dark:bg-[#0C1619] border border-[#DDE3E6] dark:border-[#1A2B2F] rounded-2xl overflow-hidden animate-panel">
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-[#E9EEF0] dark:border-[#1A2B2F] flex flex-wrap items-center justify-between gap-3 bg-[#F6F8F9] dark:bg-[#091215]">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[#0F1D21] dark:text-[#ECF3F4] truncate flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-[#0B5E56] dark:text-[#14B8A6] shrink-0" />
                  {previewDoc.title}
                </p>
                <p className="text-[11px] font-mono text-[#64767C] dark:text-[#7E949A] truncate mt-0.5 tabular-nums">
                  {previewDoc.patientId} · {previewDoc.originalFilename} · {(previewDoc.sizeBytes / 1024).toFixed(1)} KB · SHA-256 {previewDoc.sha256Digest.slice(0, 12)}…
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownload(previewDoc)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 text-white dark:text-[#051412] bg-[#0B5E56] hover:bg-[#084B44] dark:bg-[#14B8A6] dark:hover:bg-[#2DD4BF] rounded-lg cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  className="p-1.5 rounded-lg text-[#64767C] hover:text-[#0F1D21] dark:hover:text-white hover:bg-[#E9EEF0] dark:hover:bg-[#1A2B2F] cursor-pointer transition-colors"
                  aria-label="Close document preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="flex-1 bg-[#EEF2F3] dark:bg-[#070E10] flex items-center justify-center overflow-auto p-4">
              {previewLoading ? (
                <div className="text-center space-y-2">
                  <Lock className="w-6 h-6 text-[#0B5E56] dark:text-[#14B8A6] mx-auto" />
                  <p className="text-sm font-medium text-[#0F1D21] dark:text-[#ECF3F4]">
                    Decrypting AES-256-GCM envelope in memory...
                  </p>
                  <p className="text-xs text-[#64767C] dark:text-[#7E949A]">
                    Plaintext bytes are never written to browser storage.
                  </p>
                </div>
              ) : previewError ? (
                <div className="max-w-md p-5 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1012] border border-[#FECACA] dark:border-[#7F1D1D] text-center space-y-2">
                  <AlertTriangle className="w-6 h-6 text-[#B91C1C] dark:text-[#FCA5A5] mx-auto" />
                  <p className="text-sm font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                    {previewError}
                  </p>
                </div>
              ) : previewUrl && previewDoc.mimeType === "application/pdf" ? (
                <iframe
                  src={previewUrl}
                  title={previewDoc.title}
                  className="w-full h-full rounded-lg bg-white border border-[#DDE3E6] dark:border-[#1A2B2F]"
                />
              ) : previewUrl && previewDoc.mimeType.startsWith("image/") ? (
                <img
                  src={previewUrl}
                  alt={previewDoc.title}
                  className="max-w-full max-h-full object-contain rounded-lg border border-[#DDE3E6] dark:border-[#1A2B2F]"
                />
              ) : (
                <p className="text-sm text-[#43555B] dark:text-[#94A8AE]">
                  Preview unavailable for {previewDoc.mimeType}. Use Download to open locally.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
