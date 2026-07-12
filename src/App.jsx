import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  BookOpen, Upload, History, BarChart3, Download, Plus, Trash2,
  CheckCircle2, XCircle, ChevronLeft, ChevronRight, FileJson,
  ClipboardList, X, AlertCircle, Mail, LogOut
} from 'lucide-react';
import { supabase } from './supabaseClient';

// ---------- helpers ----------
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function sanitizeSheetName(name) {
  const cleaned = name.replace(/[[\]:*?/\\]/g, '').slice(0, 31);
  return cleaned || 'Sheet';
}
function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

const SAMPLE_JSON = `{
  "subject": "英文單字 Lv.1",
  "questions": [
    { "type": "mc", "question": "「abundant」最接近的意思是？", "options": ["稀少的", "豐富的", "危險的", "安靜的"], "answer": "豐富的" },
    { "type": "text", "question": "請輸入「圖書館」的英文單字", "answer": "library" }
  ]
}`;

// ================= Auth wrapper =================
export default function App() {
  const [session, setSession] = useState(undefined); // undefined = loading, null = signed out

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => listener.subscription.unsubscribe();
  }, []);

  if (session === undefined) {
    return <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-400 font-mono text-sm">載入中…</div>;
  }
  if (!session) return <Login />;
  return <StudyRoom user={session.user} />;
}

function Login() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
    setLoading(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <div className="max-w-sm w-full bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex items-center gap-2 font-serif text-xl mb-1">
          <BookOpen size={22} className="text-amber-500" /> 自習室
        </div>
        <p className="text-sm text-slate-500 mb-5">輸入 Email，我們會寄一個登入連結給你——電腦、手機都可以用同一個帳號同步。</p>
        {sent ? (
          <div className="flex items-start gap-2 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md p-3">
            <Mail size={16} className="mt-0.5 shrink-0" /> 登入連結已寄到 {email}，請到信箱點擊連結完成登入。
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3 py-2.5 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            {error && <p className="text-xs text-red-600 flex items-center gap-1"><AlertCircle size={13} /> {error}</p>}
            <button disabled={loading} type="submit" className="w-full px-4 py-2.5 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-700 disabled:opacity-50">
              {loading ? '寄送中…' : '寄送登入連結'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

// ================= Main app =================
function StudyRoom({ user }) {
  const [ready, setReady] = useState(false);
  const [subjects, setSubjects] = useState([]);
  const [history, setHistory] = useState([]);
  const [view, setView] = useState('dashboard');
  const [quiz, setQuiz] = useState(null);
  const [importText, setImportText] = useState(SAMPLE_JSON);
  const [importError, setImportError] = useState('');
  const [toast, setToast] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [statsSubjectId, setStatsSubjectId] = useState(null);
  const [historyFilter, setHistoryFilter] = useState('all');
  const fileInputRef = useRef(null);
  const [stampIn, setStampIn] = useState(false);

  useEffect(() => { loadAll(); }, []);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(''), 2600);
      return () => clearTimeout(t);
    }
  }, [toast]);

  async function loadAll() {
    const { data: subjectsData, error: sErr } = await supabase
      .from('subjects').select('*').eq('user_id', user.id).order('created_at');
    if (!sErr && subjectsData) {
      setSubjects(subjectsData.map((s) => ({ id: s.id, name: s.name, questions: s.questions, createdAt: s.created_at })));
    }
    const { data: historyData, error: hErr } = await supabase
      .from('quiz_history').select('*').eq('user_id', user.id).order('date', { ascending: false });
    if (!hErr && historyData) {
      setHistory(historyData.map((h) => ({
        id: h.id, subjectId: h.subject_id, subjectName: h.subject_name, date: h.date,
        total: h.total, correct: h.correct, wrongIds: h.wrong_ids || [], askedIds: h.asked_ids || []
      })));
    }
    setReady(true);
  }

  async function parseAndImport(jsonStr, fallbackName) {
    try {
      const data = JSON.parse(jsonStr);
      const name = (data.subject || data.name || fallbackName || '未命名科目').trim();
      const raw = data.questions;
      if (!Array.isArray(raw) || raw.length === 0) throw new Error('找不到 questions 陣列，或陣列是空的');
      const questions = raw.map((q, i) => {
        const qText = (q.question || q.q || '').trim();
        if (!qText) throw new Error(`第 ${i + 1} 題缺少 question 欄位`);
        if (q.answer === undefined || q.answer === null || q.answer === '') {
          throw new Error(`第 ${i + 1} 題缺少 answer 欄位`);
        }
        const type = q.type === 'text' ? 'text' : 'mc';
        if (type === 'mc' && (!Array.isArray(q.options) || q.options.length < 2)) {
          throw new Error(`第 ${i + 1} 題為選擇題，但 options 少於 2 個`);
        }
        return {
          id: `${i}-${qText.slice(0, 20)}`,
          type,
          question: qText,
          options: type === 'mc' ? q.options.map(String) : undefined,
          answer: String(q.answer),
          explanation: q.explanation ? String(q.explanation) : ''
        };
      });

      const { data: inserted, error } = await supabase
        .from('subjects')
        .insert({ user_id: user.id, name, questions })
        .select()
        .single();
      if (error) throw new Error(error.message);

      setSubjects((prev) => [...prev, { id: inserted.id, name: inserted.name, questions: inserted.questions, createdAt: inserted.created_at }]);
      setImportError('');
      setToast(`已匯入「${name}」，共 ${questions.length} 題`);
      setView('dashboard');
    } catch (e) {
      setImportError('匯入失敗：' + e.message);
    }
  }

  function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setImportText(ev.target.result);
      parseAndImport(ev.target.result, file.name.replace(/\.(json|txt)$/i, ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function deleteSubject(id) {
    const { error } = await supabase.from('subjects').delete().eq('id', id);
    if (!error) {
      setSubjects((prev) => prev.filter((s) => s.id !== id));
      setToast('已刪除科目');
    }
    setConfirmDeleteId(null);
  }

  function startQuiz(subject, count) {
    const pool = shuffle(subject.questions);
    const selected = count === 'all' ? pool : pool.slice(0, Math.min(count, pool.length));
    setQuiz({ subjectId: subject.id, subjectName: subject.name, questions: selected, index: 0, answers: {}, submitted: false, results: null, record: null });
    setStampIn(false);
    setView('quiz');
  }

  function setAnswer(qid, val) {
    setQuiz((q) => ({ ...q, answers: { ...q.answers, [qid]: val } }));
  }

  async function gradeQuiz() {
    let correct = 0;
    const wrongIds = [];
    const results = quiz.questions.map((q) => {
      const given = (quiz.answers[q.id] || '').toString().trim();
      let isCorrect;
      if (q.type === 'mc') {
        isCorrect = given === q.answer;
      } else {
        const accepted = q.answer.split('|').map((a) => a.trim().toLowerCase());
        isCorrect = accepted.includes(given.toLowerCase());
      }
      if (isCorrect) correct++; else wrongIds.push(q.id);
      return { ...q, given, isCorrect };
    });

    const askedIds = quiz.questions.map((q) => q.id);
    const { data: inserted, error } = await supabase
      .from('quiz_history')
      .insert({
        user_id: user.id, subject_id: quiz.subjectId, subject_name: quiz.subjectName,
        total: quiz.questions.length, correct, wrong_ids: wrongIds, asked_ids: askedIds
      })
      .select()
      .single();

    const record = {
      id: inserted?.id || crypto.randomUUID(),
      subjectId: quiz.subjectId, subjectName: quiz.subjectName,
      date: inserted?.date || new Date().toISOString(),
      total: quiz.questions.length, correct, wrongIds, askedIds
    };
    if (!error) setHistory((prev) => [record, ...prev]);
    setQuiz((q) => ({ ...q, submitted: true, results, record }));
    setTimeout(() => setStampIn(true), 120);
  }

  function computeStats(subjectId) {
    const subject = subjects.find((s) => s.id === subjectId);
    if (!subject) return [];
    const asked = {}, wrong = {};
    history.filter((h) => h.subjectId === subjectId).forEach((h) => {
      (h.askedIds || []).forEach((id) => { asked[id] = (asked[id] || 0) + 1; });
      (h.wrongIds || []).forEach((id) => { wrong[id] = (wrong[id] || 0) + 1; });
    });
    return subject.questions
      .map((q) => ({
        question: q.question,
        askedCount: asked[q.id] || 0,
        wrongCount: wrong[q.id] || 0,
        rate: asked[q.id] ? (wrong[q.id] || 0) / asked[q.id] : null
      }))
      .filter((s) => s.askedCount > 0)
      .sort((a, b) => b.wrongCount - a.wrongCount || b.rate - a.rate);
  }

  function exportExcel() {
    const wb = XLSX.utils.book_new();
    const historyRows = history.map((h) => ({
      日期: fmtDate(h.date), 科目: h.subjectName, 得分: h.correct,
      總題數: h.total, 正確率: h.total ? (h.correct / h.total * 100).toFixed(1) + '%' : '-'
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(historyRows.length ? historyRows : [{ 提示: '尚無測驗紀錄' }]), '測驗紀錄');
    subjects.forEach((sub) => {
      const stats = computeStats(sub.id);
      const rows = stats.map((s) => ({
        題目: s.question, 作答次數: s.askedCount, 錯誤次數: s.wrongCount,
        錯誤率: s.rate !== null ? (s.rate * 100).toFixed(1) + '%' : '-'
      }));
      if (rows.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sanitizeSheetName(sub.name));
    });
    XLSX.writeFile(wb, `學習紀錄_${new Date().toISOString().slice(0, 10)}.xlsx`);
    setToast('已匯出 Excel');
  }

  const totalQuizzes = history.length;
  const avgRate = totalQuizzes ? (history.reduce((s, h) => s + h.correct / h.total, 0) / totalQuizzes * 100).toFixed(1) : null;

  if (!ready) {
    return <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-400 font-mono text-sm">載入中…</div>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans">
      <header className="sticky top-0 z-20 bg-slate-900 text-slate-100 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <button onClick={() => setView('dashboard')} className="flex items-center gap-2 font-serif text-lg tracking-wide">
            <BookOpen size={20} className="text-amber-400" />
            自習室
          </button>
          <nav className="flex items-center gap-1 sm:gap-2 text-sm">
            <NavBtn active={view === 'dashboard'} onClick={() => setView('dashboard')} icon={<ClipboardList size={16} />} label="主頁" />
            <NavBtn active={view === 'history'} onClick={() => setView('history')} icon={<History size={16} />} label="紀錄" />
            <NavBtn active={view === 'stats'} onClick={() => setView('stats')} icon={<BarChart3 size={16} />} label="統計" />
            <button onClick={exportExcel} className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 text-slate-900 font-medium hover:bg-amber-400 transition-colors">
              <Download size={16} /> 匯出
            </button>
            <button onClick={() => supabase.auth.signOut()} title="登出" className="p-1.5 text-slate-400 hover:text-white">
              <LogOut size={16} />
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        {view === 'dashboard' && (
          <Dashboard
            subjects={subjects}
            history={history}
            totalQuizzes={totalQuizzes}
            avgRate={avgRate}
            onStart={startQuiz}
            onStats={(id) => { setStatsSubjectId(id); setView('stats'); }}
            onDelete={deleteSubject}
            confirmDeleteId={confirmDeleteId}
            setConfirmDeleteId={setConfirmDeleteId}
            onGoImport={() => setView('import')}
            onExport={exportExcel}
          />
        )}

        {view === 'import' && (
          <ImportView
            importText={importText}
            setImportText={setImportText}
            importError={importError}
            onImport={() => parseAndImport(importText, null)}
            fileInputRef={fileInputRef}
            onFileUpload={handleFileUpload}
          />
        )}

        {view === 'quiz' && quiz && (
          <QuizView quiz={quiz} setAnswer={setAnswer} setQuiz={setQuiz} gradeQuiz={gradeQuiz} stampIn={stampIn}
            onExit={() => { setQuiz(null); setView('dashboard'); }}
            onRetry={() => { const subj = subjects.find(s => s.id === quiz.subjectId); if (subj) startQuiz(subj, quiz.questions.length); }} />
        )}

        {view === 'history' && (
          <HistoryView history={history} subjects={subjects} filter={historyFilter} setFilter={setHistoryFilter} />
        )}

        {view === 'stats' && (
          <StatsView subjects={subjects} statsSubjectId={statsSubjectId} setStatsSubjectId={setStatsSubjectId} computeStats={computeStats} />
        )}
      </main>

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 bg-slate-900 text-slate-100 px-4 py-2.5 rounded-full text-sm shadow-lg z-30 flex items-center gap-2">
          <CheckCircle2 size={16} className="text-emerald-400" /> {toast}
        </div>
      )}
    </div>
  );
}

function NavBtn({ active, onClick, icon, label }) {
  return (
    <button onClick={onClick} className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md transition-colors ${active ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>
      {icon}<span className="hidden sm:inline">{label}</span>
    </button>
  );
}

// ---------- Dashboard ----------
function Dashboard({ subjects, history, totalQuizzes, avgRate, onStart, onStats, onDelete, confirmDeleteId, setConfirmDeleteId, onGoImport, onExport }) {
  const [pickerFor, setPickerFor] = useState(null);

  if (subjects.length === 0) {
    return (
      <div className="text-center py-16">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-amber-100 text-amber-600 mb-5">
          <FileJson size={28} />
        </div>
        <h1 className="font-serif text-2xl mb-2">還沒有任何科目</h1>
        <p className="text-slate-500 mb-6 max-w-md mx-auto text-sm">匯入一份 JSON 題庫，開始建立你的自習室——選擇題、填空題都支援，每次測驗都會自動記錄成績。</p>
        <button onClick={onGoImport} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-slate-900 text-white font-medium hover:bg-slate-700 transition-colors">
          <Upload size={16} /> 匯入第一個科目
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-3 mb-8">
        <StatCard label="科目數" value={subjects.length} />
        <StatCard label="累計測驗" value={totalQuizzes} />
        <StatCard label="平均正確率" value={avgRate !== null ? avgRate + '%' : '—'} />
      </div>

      <div className="flex items-center justify-between mb-4">
        <h2 className="font-serif text-xl">我的科目</h2>
        <div className="flex gap-2">
          <button onClick={onExport} className="sm:hidden flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-slate-300 hover:bg-slate-100">
            <Download size={14} /> 匯出
          </button>
          <button onClick={onGoImport} className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-slate-300 hover:bg-slate-100">
            <Plus size={15} /> 新增科目
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        {subjects.map((s) => {
          const subjectHistory = history.filter((h) => h.subjectId === s.id);
          const last = subjectHistory[0];
          return (
            <div key={s.id} className="bg-white border border-slate-200 rounded-lg p-4 relative">
              <div className="flex items-start justify-between">
                <h3 className="font-serif text-lg pr-6">{s.name}</h3>
                <button onClick={() => setConfirmDeleteId(confirmDeleteId === s.id ? null : s.id)} className="text-slate-300 hover:text-red-600 absolute top-4 right-4">
                  <Trash2 size={16} />
                </button>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-1">{s.questions.length} 題 · {last ? `上次測驗 ${fmtDate(last.date)}` : '尚未測驗'}</p>

              {confirmDeleteId === s.id && (
                <div className="mt-3 flex items-center gap-2 bg-red-50 border border-red-200 rounded-md p-2 text-sm text-red-700">
                  <AlertCircle size={14} /> 確定刪除此科目與題庫？
                  <button onClick={() => onDelete(s.id)} className="ml-auto px-2 py-0.5 bg-red-700 text-white rounded">刪除</button>
                  <button onClick={() => setConfirmDeleteId(null)} className="px-2 py-0.5 border border-red-300 rounded">取消</button>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                {pickerFor === s.id ? (
                  <>
                    <button onClick={() => onStart(s, 10)} className="text-xs px-2.5 py-1 rounded bg-slate-800 text-white">10 題</button>
                    <button onClick={() => onStart(s, 20)} className="text-xs px-2.5 py-1 rounded bg-slate-800 text-white">20 題</button>
                    <button onClick={() => onStart(s, 'all')} className="text-xs px-2.5 py-1 rounded bg-slate-800 text-white">全部 ({s.questions.length})</button>
                    <button onClick={() => setPickerFor(null)} className="text-xs px-2 py-1 text-slate-400">取消</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => setPickerFor(s.id)} className="text-xs px-3 py-1.5 rounded-md bg-amber-500 text-slate-900 font-medium hover:bg-amber-400">開始測驗</button>
                    <button onClick={() => onStats(s.id)} className="text-xs px-3 py-1.5 rounded-md border border-slate-300 hover:bg-slate-100">錯題統計</button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StatCard({ label, value }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-3 text-center">
      <div className="font-mono text-2xl text-slate-800">{value}</div>
      <div className="text-[11px] text-slate-400 mt-0.5">{label}</div>
    </div>
  );
}

// ---------- Import ----------
function ImportView({ importText, setImportText, importError, onImport, fileInputRef, onFileUpload }) {
  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="font-serif text-2xl mb-1">匯入科目</h1>
      <p className="text-sm text-slate-500 mb-5">貼上 JSON，或上傳 .json 檔案。填空題答案可用「|」分隔多個可接受答案，例如 <code className="font-mono text-xs bg-slate-100 px-1 rounded">"answer": "library|the library"</code>。</p>

      <div className="flex gap-2 mb-3">
        <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-slate-300 hover:bg-slate-100">
          <Upload size={15} /> 上傳 JSON 檔案
        </button>
        <input ref={fileInputRef} type="file" accept=".json,.txt" onChange={onFileUpload} className="hidden" />
      </div>

      <textarea
        value={importText}
        onChange={(e) => setImportText(e.target.value)}
        rows={12}
        className="w-full font-mono text-xs bg-slate-900 text-emerald-300 rounded-lg p-4 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
        spellCheck={false}
      />

      {importError && (
        <div className="mt-3 flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
          <AlertCircle size={15} className="mt-0.5 shrink-0" /> {importError}
        </div>
      )}

      <button onClick={onImport} className="mt-4 flex items-center gap-2 px-5 py-2.5 rounded-md bg-slate-900 text-white font-medium hover:bg-slate-700">
        <FileJson size={16} /> 確認匯入
      </button>

      <div className="mt-8 text-xs text-slate-400 leading-relaxed border-t border-slate-200 pt-4">
        <p className="font-medium text-slate-500 mb-1">格式說明</p>
        <p>subject：科目名稱（字串）</p>
        <p>questions：陣列，每題需要 type（"mc" 或 "text"）、question、answer；mc 題另需 options 陣列；explanation 為選填的詳解。</p>
      </div>
    </div>
  );
}

// ---------- Quiz ----------
function QuizView({ quiz, setAnswer, setQuiz, gradeQuiz, stampIn, onExit, onRetry }) {
  if (quiz.submitted) {
    const pct = Math.round((quiz.record.correct / quiz.record.total) * 100);
    const pass = pct >= 60;
    return (
      <div className="max-w-2xl mx-auto">
        <div className="flex flex-col items-center py-6">
          <div className={`relative w-32 h-32 rounded-full border-4 flex items-center justify-center font-serif transition-all duration-500 ease-out ${pass ? 'border-emerald-600 text-emerald-700' : 'border-red-700 text-red-700'} ${stampIn ? 'scale-100 opacity-100 rotate-[-8deg]' : 'scale-150 opacity-0 rotate-0'}`}>
            <div className="text-center leading-tight">
              <div className="text-3xl font-mono">{pct}</div>
              <div className="text-xs tracking-widest">分</div>
            </div>
          </div>
          <p className="mt-4 text-slate-500 text-sm font-mono">{quiz.record.correct} / {quiz.record.total} 答對 · {quiz.subjectName}</p>
        </div>

        <div className="space-y-3">
          {quiz.results.map((r, i) => (
            <div key={r.id} className={`rounded-lg border p-3.5 ${r.isCorrect ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}>
              <div className="flex items-start gap-2">
                {r.isCorrect ? <CheckCircle2 size={16} className="text-emerald-600 mt-0.5 shrink-0" /> : <XCircle size={16} className="text-red-600 mt-0.5 shrink-0" />}
                <div className="text-sm">
                  <p className="text-slate-800">{i + 1}. {r.question}</p>
                  {!r.isCorrect && <p className="text-red-700 mt-1">你的答案：{r.given || '（未作答）'}</p>}
                  <p className="text-slate-600 mt-0.5">正確答案：{r.answer.replace(/\|/g, ' / ')}</p>
                  {r.explanation && <p className="text-slate-400 mt-1 text-xs">詳解：{r.explanation}</p>}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex gap-3 mt-6">
          <button onClick={onExit} className="px-4 py-2 rounded-md border border-slate-300 hover:bg-slate-100 text-sm">返回主頁</button>
          <button onClick={onRetry} className="px-4 py-2 rounded-md bg-slate-900 text-white text-sm hover:bg-slate-700">再測一次</button>
        </div>
      </div>
    );
  }

  const q = quiz.questions[quiz.index];
  const isLast = quiz.index === quiz.questions.length - 1;
  const answered = quiz.answers[q.id] !== undefined && quiz.answers[q.id] !== '';

  return (
    <div className="max-w-xl mx-auto">
      <div className="flex items-center justify-between mb-1 text-xs text-slate-400 font-mono">
        <span>{quiz.subjectName}</span>
        <span>{quiz.index + 1} / {quiz.questions.length}</span>
      </div>
      <div className="h-1.5 bg-slate-200 rounded-full mb-6 overflow-hidden">
        <div className="h-full bg-amber-500 transition-all" style={{ width: `${((quiz.index + 1) / quiz.questions.length) * 100}%` }} />
      </div>

      <h2 className="font-serif text-xl mb-5 leading-snug">{q.question}</h2>

      {q.type === 'mc' ? (
        <div className="space-y-2.5">
          {q.options.map((opt, i) => {
            const selected = quiz.answers[q.id] === opt;
            return (
              <button key={i} onClick={() => setAnswer(q.id, opt)}
                className={`w-full text-left px-4 py-3 rounded-md border text-sm transition-colors ${selected ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white hover:border-slate-400'}`}>
                {opt}
              </button>
            );
          })}
        </div>
      ) : (
        <input
          type="text"
          value={quiz.answers[q.id] || ''}
          onChange={(e) => setAnswer(q.id, e.target.value)}
          placeholder="輸入你的答案"
          className="w-full px-4 py-3 rounded-md border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 text-sm"
        />
      )}

      <div className="flex items-center justify-between mt-8">
        <button disabled={quiz.index === 0} onClick={() => setQuiz((s) => ({ ...s, index: s.index - 1 }))}
          className="flex items-center gap-1 text-sm text-slate-500 disabled:opacity-30 hover:text-slate-800">
          <ChevronLeft size={16} /> 上一題
        </button>
        {isLast ? (
          <button onClick={gradeQuiz} disabled={!answered} className="flex items-center gap-1.5 px-5 py-2 rounded-md bg-amber-500 text-slate-900 font-medium disabled:opacity-40 hover:bg-amber-400">
            交卷
          </button>
        ) : (
          <button onClick={() => setQuiz((s) => ({ ...s, index: s.index + 1 }))} disabled={!answered}
            className="flex items-center gap-1 text-sm text-slate-800 disabled:opacity-30 hover:text-amber-600">
            下一題 <ChevronRight size={16} />
          </button>
        )}
      </div>
      <button onClick={onExit} className="mt-6 flex items-center gap-1 text-xs text-slate-400 hover:text-red-600">
        <X size={13} /> 結束測驗
      </button>
    </div>
  );
}

// ---------- History ----------
function HistoryView({ history, subjects, filter, setFilter }) {
  const filtered = filter === 'all' ? history : history.filter((h) => h.subjectId === filter);
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="font-serif text-2xl">測驗紀錄</h1>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="text-sm border border-slate-300 rounded-md px-2 py-1.5 bg-white">
          <option value="all">全部科目</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      {filtered.length === 0 ? (
        <p className="text-sm text-slate-400 py-10 text-center">尚無符合的測驗紀錄</p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-400 text-xs">
              <tr><th className="text-left font-normal px-4 py-2">日期</th><th className="text-left font-normal px-4 py-2">科目</th><th className="text-right font-normal px-4 py-2">分數</th><th className="text-right font-normal px-4 py-2">正確率</th></tr>
            </thead>
            <tbody>
              {filtered.map((h) => {
                const rate = h.total ? Math.round((h.correct / h.total) * 100) : 0;
                return (
                  <tr key={h.id} className="border-t border-slate-100">
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{fmtDate(h.date)}</td>
                    <td className="px-4 py-2.5">{h.subjectName}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{h.correct}/{h.total}</td>
                    <td className={`px-4 py-2.5 text-right font-mono ${rate >= 60 ? 'text-emerald-600' : 'text-red-600'}`}>{rate}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------- Stats ----------
function StatsView({ subjects, statsSubjectId, setStatsSubjectId, computeStats }) {
  const activeId = statsSubjectId && subjects.find((s) => s.id === statsSubjectId) ? statsSubjectId : subjects[0]?.id;
  const stats = activeId ? computeStats(activeId) : [];

  if (subjects.length === 0) return <p className="text-sm text-slate-400 py-10 text-center">尚無科目可供分析</p>;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="font-serif text-2xl">錯題統計</h1>
        <select value={activeId} onChange={(e) => setStatsSubjectId(e.target.value)} className="text-sm border border-slate-300 rounded-md px-2 py-1.5 bg-white">
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      {stats.length === 0 ? (
        <p className="text-sm text-slate-400 py-10 text-center">此科目尚無測驗資料</p>
      ) : (
        <div className="space-y-2.5">
          {stats.map((s, i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-slate-800">{s.question}</p>
                <span className="shrink-0 font-mono text-xs text-red-700">{s.wrongCount}/{s.askedCount}</span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                <div className="h-full bg-red-500" style={{ width: `${Math.round((s.rate || 0) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
