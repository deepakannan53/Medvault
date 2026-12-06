import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FilePlus2, Paperclip, Send, XCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ChatMessageItem, ConversationItem, DocumentRequestItem, MedicalDocument } from '../../types/medvault';
import { apiDownloadFile, apiFetch } from '../../utils/api';

export function ChatAndRequestsPage({ initialSubView = 'chat' }: { initialSubView?: 'chat' | 'history' }) {
  const { user, socket } = useAuth();
  const { t } = useLanguage();
  const [subView, setSubView] = useState<'chat' | 'history'>(initialSubView);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [docRequests, setDocRequests] = useState<DocumentRequestItem[]>([]);
  const [myDocs, setMyDocs] = useState<MedicalDocument[]>([]);
  const [searchConv, setSearchConv] = useState('');
  const [msgText, setMsgText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Doctor "Request Document" modal inside chat
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqCat, setReqCat] = useState('MRI');
  const [reqDesc, setReqDesc] = useState('');
  const [reqReason, setReqReason] = useState('');
  const [reqPriority, setReqPriority] = useState('High');
  const [reqByDate, setReqByDate] = useState('2026-11-30');

  // Patient approve modal
  const [approvingReq, setApprovingReq] = useState<DocumentRequestItem | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<number | ''>('');
  const [uploadNewFile, setUploadNewFile] = useState<File | null>(null);

  async function loadConversationsAndRequests() {
    try {
      const [cRes, rRes] = await Promise.all([
        apiFetch<{ conversations: ConversationItem[] }>('/api/chat/conversations'),
        apiFetch<{ requests: DocumentRequestItem[] }>('/api/documents/requests'),
      ]);
      setConversations(cRes.conversations);
      setDocRequests(rRes.requests);
      if (!selectedConvId && cRes.conversations.length > 0) {
        setSelectedConvId(cRes.conversations[0].id);
      }
      if (user?.role === 'patient') {
        const dRes = await apiFetch<{ documents: MedicalDocument[] }>('/api/documents');
        setMyDocs(dRes.documents);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load communications');
    }
  }

  useEffect(() => {
    loadConversationsAndRequests();
  }, [user?.id]);

  useEffect(() => {
    if (!selectedConvId) return;
    apiFetch<{ messages: ChatMessageItem[] }>(`/api/chat/conversations/${selectedConvId}/messages`)
      .then((d) => setMessages(d.messages))
      .catch(() => {});

    if (socket) {
      socket.emit('chat:join', selectedConvId);
      const handler = (incoming: ChatMessageItem) => {
        if (incoming.conversation_id === selectedConvId) {
          setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        }
      };
      socket.on('chat:message', handler);
      return () => {
        socket.emit('chat:leave', selectedConvId);
        socket.off('chat:message', handler);
      };
    }
  }, [selectedConvId, socket]);

  const activeConv = conversations.find((c) => c.id === selectedConvId);

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedConvId || !msgText.trim()) return;
    setError('');
    try {
      const res = await apiFetch<{ message: ChatMessageItem }>(`/api/chat/conversations/${selectedConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: msgText.trim() }),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setMsgText('');
    } catch (err: any) {
      setError(err?.message || 'Send failed');
    }
  }

  async function handleCreateDocRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv) return;
    setError('');
    try {
      await apiFetch('/api/documents/requests', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: activeConv.patient_id,
          conversation_id: activeConv.id,
          category: reqCat,
          description: reqDesc,
          reason: reqReason,
          priority: reqPriority,
          required_by: reqByDate,
        }),
      });
      setReqModalOpen(false);
      setReqDesc('');
      setReqReason('');
      setNotice('Document request sent inside chat.');
      await loadConversationsAndRequests();
      const mRes = await apiFetch<{ messages: ChatMessageItem[] }>(`/api/chat/conversations/${activeConv.id}/messages`);
      setMessages(mRes.messages);
    } catch (err: any) {
      setError(err?.message || 'Request failed');
    }
  }

  async function handleApproveSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!approvingReq) return;
    setError('');
    try {
      let docIdToGrant = selectedDocId ? Number(selectedDocId) : null;
      if (uploadNewFile) {
        const fd = new FormData();
        fd.append('file', uploadNewFile);
        fd.append('patient_id', String(approvingReq.patient_id));
        fd.append('category', approvingReq.category);
        fd.append('description', approvingReq.description);
        const up = await apiFetch<{ id: number }>('/api/documents/upload', { method: 'POST', body: fd });
        docIdToGrant = up.id;
      }
      if (!docIdToGrant) {
        setError('Select an existing document or upload a new file.');
        return;
      }

      await apiFetch(`/api/documents/requests/${approvingReq.id}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action: 'approve', document_id: docIdToGrant, expires_hours: 48 }),
      });

      setApprovingReq(null);
      setUploadNewFile(null);
      setSelectedDocId('');
      setNotice('Document approved and time-limited access granted.');
      await loadConversationsAndRequests();
      if (selectedConvId) {
        const mRes = await apiFetch<{ messages: ChatMessageItem[] }>(`/api/chat/conversations/${selectedConvId}/messages`);
        setMessages(mRes.messages);
      }
    } catch (err: any) {
      setError(err?.message || 'Approval failed');
    }
  }

  async function handleQuickResponse(reqId: number, action: 'reject' | 'clarify') {
    const note =
      action === 'clarify'
        ? 'Please confirm the exact scan date required.'
        : 'Patient declined sharing this document.';
    try {
      await apiFetch(`/api/documents/requests/${reqId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action, clarification_note: note }),
      });
      await loadConversationsAndRequests();
      if (selectedConvId) {
        const mRes = await apiFetch<{ messages: ChatMessageItem[] }>(`/api/chat/conversations/${selectedConvId}/messages`);
        setMessages(mRes.messages);
      }
    } catch (err: any) {
      setError(err?.message || 'Action failed');
    }
  }

  const filteredConvs = conversations.filter(
    (c) =>
      c.other_user_name.toLowerCase().includes(searchConv.toLowerCase()) ||
      c.patient_name.toLowerCase().includes(searchConv.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setSubView('chat')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              subView === 'chat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Real-Time Conversations
          </button>
          <button
            type="button"
            onClick={() => setSubView('history')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              subView === 'history' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Document Request History ({docRequests.length})
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-800">{notice}</div>}

      {subView === 'chat' ? (
        <div className="grid h-[620px] overflow-hidden rounded-xl border border-slate-200 bg-white lg:grid-cols-12">
          {/* Conversation list */}
          <div className="flex flex-col border-b border-slate-200 lg:col-span-4 lg:border-b-0 lg:border-r">
            <div className="border-b border-slate-100 p-3">
              <input
                type="text"
                value={searchConv}
                onChange={(e) => setSearchConv(e.target.value)}
                placeholder="Search conversations..."
                aria-label="Search conversations"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
              {filteredConvs.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">No active conversations yet.</p>
              ) : (
                filteredConvs.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedConvId(c.id)}
                    className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${
                      selectedConvId === c.id ? 'bg-teal-50/70' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900">{c.other_user_name}</span>
                      {c.unread_count > 0 && (
                        <span className="rounded-full bg-teal-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                          {c.unread_count}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{c.last_message || 'Start conversation'}</p>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Active Chat Thread */}
          <div className="flex flex-col lg:col-span-8">
            {activeConv ? (
              <>
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{activeConv.other_user_name}</h3>
                    <p className="text-[11px] text-slate-500">
                      {t(`role.${activeConv.other_user_role}`)} · Patient: {activeConv.patient_name}
                    </p>
                  </div>
                  {(user?.role === 'doctor' || user?.role === 'insurance_personnel') && (
                    <button
                      type="button"
                      onClick={() => setReqModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      <span>Request Document</span>
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
                  {messages.map((m) => {
                    const isMe = m.sender_id === user?.id;
                    return (
                      <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs ${
                            isMe ? 'bg-teal-700 text-white' : 'border border-slate-200 bg-white text-slate-800'
                          }`}
                        >
                          <p className={`text-[10px] font-medium ${isMe ? 'text-teal-100' : 'text-slate-400'}`}>
                            {m.sender_name} · {m.created_at.slice(11, 16)}
                          </p>
                          <p className="mt-1 leading-relaxed">{m.content}</p>

                          {m.attachment_doc_id && (
                            <button
                              type="button"
                              onClick={() => apiDownloadFile(`/api/documents/${m.attachment_doc_id}/download`, m.attachment_name || 'document')}
                              className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                                isMe ? 'bg-teal-800 text-white hover:bg-teal-900' : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                              }`}
                            >
                              <Paperclip className="h-3 w-3" />
                              <span>Download {m.attachment_name || 'Attachment'}</span>
                            </button>
                          )}

                          {m.doc_request && (
                            <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">
                              <p className="text-[11px] font-semibold text-slate-900">
                                {m.doc_request.request_uid} · {m.doc_request.category} · Priority: {m.doc_request.priority}
                              </p>
                              <p className="mt-1 text-[11px] text-slate-600">Reason: {m.doc_request.reason}</p>
                              <p className="mt-1 text-[11px] text-slate-500">
                                Required by {m.doc_request.required_by} · Status: <strong className="capitalize">{m.doc_request.status}</strong>
                              </p>

                              {user?.role === 'patient' && m.doc_request.status === 'pending' && (
                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setApprovingReq(m.doc_request!)}
                                    className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
                                  >
                                    Approve & Attach
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickResponse(m.doc_request!.id, 'clarify')}
                                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    {t('common.clarify')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickResponse(m.doc_request!.id, 'reject')}
                                    className="rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                                  >
                                    {t('common.reject')}
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleSendMessage} className="flex items-center gap-2 border-t border-slate-200 p-3">
                  <input
                    type="text"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="Type a secure clinical message..."
                    aria-label="Message text"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!msgText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
                Select a conversation to begin messaging.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Document Request History Table */
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Request ID</th>
                <th className="px-4 py-3 font-semibold">Requester</th>
                <th className="px-4 py-3 font-semibold">Patient</th>
                <th className="px-4 py-3 font-semibold">Category & Reason</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {docRequests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">{t('common.noData')}</td>
                </tr>
              ) : (
                docRequests.map((req) => (
                  <tr key={req.id}>
                    <td className="px-4 py-3 font-mono text-[11px] font-semibold text-slate-900">{req.request_uid}</td>
                    <td className="px-4 py-3">{req.requester_name}</td>
                    <td className="px-4 py-3">{req.patient_name}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{req.category}: {req.description}</div>
                      <div className="text-[11px] text-slate-500">{req.reason}</div>
                    </td>
                    <td className="px-4 py-3 capitalize font-medium">
                      {req.status === 'approved' ? (
                        <span className="inline-flex items-center gap-1 text-teal-700"><CheckCircle2 className="h-3.5 w-3.5" /> Approved</span>
                      ) : req.status === 'rejected' ? (
                        <span className="inline-flex items-center gap-1 text-rose-700"><XCircle className="h-3.5 w-3.5" /> Rejected</span>
                      ) : (
                        <span className="text-amber-700">{req.status.replace('_', ' ')}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {req.status === 'approved' && req.document_id && (
                        <button
                          type="button"
                          onClick={() => apiDownloadFile(`/api/documents/${req.document_id}/download`, req.document_name || 'document')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{t('common.download')}</span>
                        </button>
                      )}
                      {user?.role === 'patient' && req.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => setApprovingReq(req)}
                          className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                        >
                          {t('common.approve')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Doctor Request Document Modal */}
      {reqModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleCreateDocRequest} className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="font-display text-base font-bold text-slate-900">Request Patient Document</h3>
            <div>
              <label htmlFor="req-cat" className="block text-xs font-medium text-slate-700">Document Category</label>
              <select
                id="req-cat"
                value={reqCat}
                onChange={(e) => setReqCat(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="MRI">MRI</option>
                <option value="X-Ray">X-Ray</option>
                <option value="Lab Report">Lab Report</option>
                <option value="Prescription">Prescription</option>
                <option value="Discharge Summary">Discharge Summary</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-desc" className="block text-xs font-medium text-slate-700">Document Description</label>
              <input
                id="req-desc"
                type="text"
                required
                value={reqDesc}
                onChange={(e) => setReqDesc(e.target.value)}
                placeholder="e.g., Previous Brain MRI Scan"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="req-reason" className="block text-xs font-medium text-slate-700">Clinical / Claim Reason</label>
              <input
                id="req-reason"
                type="text"
                required
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                placeholder="e.g., Pre-consultation comparison"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="req-prio" className="block text-xs font-medium text-slate-700">Priority</label>
                <select
                  id="req-prio"
                  value={reqPriority}
                  onChange={(e) => setReqPriority(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label htmlFor="req-date" className="block text-xs font-medium text-slate-700">Required By</label>
                <input
                  id="req-date"
                  type="date"
                  value={reqByDate}
                  onChange={(e) => setReqByDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReqModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">
                Send Request
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Patient Approval & Document Selection Modal */}
      {approvingReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleApproveSubmit} className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="font-display text-base font-bold text-slate-900">Approve {approvingReq.request_uid}</h3>
            <p className="text-xs text-slate-600">
              Select an existing authorized document or upload a new file. Access grant expires automatically in 48 hours.
            </p>
            <div>
              <label htmlFor="appr-existing" className="block text-xs font-medium text-slate-700">Existing Document</label>
              <select
                id="appr-existing"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value ? Number(e.target.value) : '')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">-- Select uploaded document --</option>
                {myDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.file_name} ({d.category})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="appr-upload" className="block text-xs font-medium text-slate-700">Or Upload New File</label>
              <input
                id="appr-upload"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.dcm,.txt"
                onChange={(e) => setUploadNewFile(e.target.files?.[0] || null)}
                className="mt-1 w-full text-xs text-slate-600"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setApprovingReq(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">
                Grant 48h Access
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
