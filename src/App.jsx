import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, signInWithCustomToken } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, getDoc, addDoc, onSnapshot, query, updateDoc, arrayUnion } from 'firebase/firestore';
import { Loader2, Camera, Save, Book, LayoutDashboard, RefreshCw, ChevronRight, Bookmark, Settings, X, Highlighter, Sparkles, Database, Link2, CheckCircle2, AlertCircle, ExternalLink, Type } from 'lucide-react';

// --- Firebase Configuration ---
const firebaseConfig = JSON.parse(
  typeof __firebase_config !== 'undefined'
    ? __firebase_config
    : import.meta.env.VITE_FIREBASE_CONFIG || '{}'
);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId =
  typeof __app_id !== 'undefined'
    ? __app_id
    : import.meta.env.VITE_APP_ID || 'book-quote-app-v4';

const App = () => {
  const [user, setUser] = useState(null);
  const [view, setView] = useState('dashboard');
  const [loading, setLoading] = useState(false);
  const [books, setBooks] = useState([]);
  const [randomQuote, setRandomQuote] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  const [notionApiKey, setNotionApiKey] = useState('');
  const [notionDbId, setNotionDbId] = useState('');
  const [syncToNotion, setSyncToNotion] = useState(false);

  const [selectedBookId, setSelectedBookId] = useState('new');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [transcription, setTranscription] = useState('');
  const [pageNumber, setPageNumber] = useState('');
  const [sourceImage, setSourceImage] = useState('');

  useEffect(() => {
    const initAuth = async () => {
      const token = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;
      if (token) {
        await signInWithCustomToken(auth, token);
      } else {
        await signInAnonymously(auth);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const fetchSettings = async () => {
      const settingsDoc = await getDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'settings', 'config'));
      if (settingsDoc.exists()) {
        const data = settingsDoc.data();
        setNotionApiKey(data.notionApiKey || '');
        setNotionDbId(data.notionDbId || '');
        setSyncToNotion(data.syncToNotion || false);
      }
    };
    fetchSettings();

    const q = collection(db, 'artifacts', appId, 'users', user.uid, 'books');
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setBooks(data);
      const allQuotes = data.flatMap(b => (b.quotes || []).map(q => ({ ...q, bookTitle: b.title, bookAuthor: b.author })));
      if (allQuotes.length > 0) {
        setRandomQuote(allQuotes[Math.floor(Math.random() * allQuotes.length)]);
      }
    }, (err) => console.error(err));
    return () => unsubscribe();
  }, [user]);

  const showStatus = (text, type = 'success') => {
    setStatusMsg({ text, type });
    if (type !== 'error') {
      setTimeout(() => setStatusMsg(null), 6000);
    }
  };

  // --- 文字選択ハイライト機能 ---
  const applyHighlight = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    
    if (start === end) {
      showStatus("ハイライトしたい文字を選択してください", "error");
      return;
    }

    const selectedText = transcription.substring(start, end);
    // すでにハイライトされている場合は解除、そうでなければ付与
    let newText;
    if (selectedText.startsWith('**') && selectedText.endsWith('**')) {
      newText = transcription.substring(0, start) + selectedText.slice(2, -2) + transcription.substring(end);
    } else {
      newText = transcription.substring(0, start) + `**${selectedText}**` + transcription.substring(end);
    }

    setTranscription(newText);
    
    // フォーカスを戻す
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start, start + selectedText.length + 4);
    }, 10);
  };

  const saveSettings = async () => {
    if (!user) return;
    setLoading(true);
    try {
      await setDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'settings', 'config'), {
        notionApiKey, notionDbId, syncToNotion
      });
      showStatus("設定を保存しました");
    } catch (err) {
      showStatus("設定の保存に失敗しました", "error");
    } finally {
      setLoading(false);
    }
  };

  const testNotionConnection = async () => {
    if (!notionApiKey || !notionDbId) {
      showStatus("キーとIDを入力してください", "error");
      return;
    }
    setLoading(true);
    const proxyUrl = "https://cors-anywhere.herokuapp.com/";
    const notionUrl = `https://api.notion.com/v1/databases/${notionDbId.trim()}`;

    try {
      const response = await fetch(proxyUrl + notionUrl, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${notionApiKey.trim()}`,
          'Notion-Version': '2022-06-28',
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      if (response.status === 403) throw new Error("Forbidden: プロキシ許可不足かDB招待漏れです。");
      if (!response.ok) throw new Error(`接続失敗: ${(await response.json()).message}`);
      showStatus("Notion接続成功！");
    } catch (err) {
      showStatus(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleFileSelect = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setLoading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      const originalBase64 = reader.result.split(',')[1];
      try {
        const apiKey = ""; 
        const prompt = `書籍のOCRを行い、JSON形式で回答してください。
        - text: 文字起こし全文。
        - page: ページ数（数字のみ）
        - suggestedTitle: 書名
        - suggestedAuthor: 著者名`;
        
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: "image/jpeg", data: originalBase64 } }] }],
            generationConfig: { responseMimeType: "application/json" }
          })
        });
        const result = await response.json();
        const parsed = JSON.parse(result.candidates?.[0]?.content?.parts?.[0]?.text || "{}");
        setTranscription(parsed.text || "");
        setPageNumber(parsed.page || "");
        if (selectedBookId === 'new') {
          setTitle(parsed.suggestedTitle || "");
          setAuthor(parsed.suggestedAuthor || "");
        }
        setSourceImage(reader.result);
        setView('add');
      } catch (err) { 
        showStatus("解析失敗。再試行してください。", "error");
      } finally { 
        setLoading(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    };
    reader.readAsDataURL(file);
  };

  const sendToNotion = async (quoteData) => {
    if (!syncToNotion || !notionApiKey || !notionDbId) return;
    const proxyUrl = "https://cors-anywhere.herokuapp.com/";
    const notionUrl = "https://api.notion.com/v1/pages";
    try {
      const rawPage = quoteData.pageNumber ? quoteData.pageNumber.toString().replace(/[^0-9]/g, '') : "0";
      const pageNum = parseInt(rawPage) || 0;
      const payload = {
        parent: { database_id: notionDbId.trim() },
        properties: {
          "Name": { title: [{ text: { content: `${quoteData.bookTitle} p.${quoteData.pageNumber}`.trim() } }] },
          "Book": { rich_text: [{ text: { content: (quoteData.bookTitle || "不明").trim() } }] },
          "Author": { rich_text: [{ text: { content: (quoteData.bookAuthor || "").trim() } }] },
          "Quote": { rich_text: [{ text: { content: (quoteData.transcription || "").trim() } }] },
          "Page": { number: pageNum }
        }
      };
      const response = await fetch(proxyUrl + notionUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${notionApiKey.trim()}`,
          'Content-Type': 'application/json',
          'Notion-Version': '2022-06-28',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error("Notion同期失敗");
      showStatus("Notionに同期しました！");
    } catch (err) { 
      showStatus(err.message, "error");
      throw err; 
    }
  };

  const saveToCollection = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const newQuote = {
        id: crypto.randomUUID(),
        transcription,
        pageNumber,
        createdAt: new Date().toISOString()
      };
      let finalTitle = title;
      let finalAuthor = author;
      if (selectedBookId === 'new') {
        await addDoc(collection(db, 'artifacts', appId, 'users', user.uid, 'books'), {
          title, author, quotes: [newQuote], lastUpdated: new Date().toISOString()
        });
      } else {
        const book = books.find(b => b.id === selectedBookId);
        finalTitle = book.title;
        finalAuthor = book.author;
        const bookRef = doc(db, 'artifacts', appId, 'users', user.uid, 'books', selectedBookId);
        await updateDoc(bookRef, { quotes: arrayUnion(newQuote), lastUpdated: new Date().toISOString() });
      }
      if (syncToNotion) await sendToNotion({ ...newQuote, bookTitle: finalTitle, bookAuthor: finalAuthor });
      else showStatus("保存完了");
      setTranscription('');
      setPageNumber('');
      setView('dashboard');
    } catch (err) { 
      console.error(err);
    } finally { setLoading(false); }
  };

  const renderHighlightsOnly = (text) => {
    const matches = text ? text.match(/\*\*(.*?)\*\*/g) : null;
    if (!matches) return <p className="text-xl font-serif text-slate-400 italic leading-relaxed">{text || "言葉を記録しましょう。"}</p>;
    return matches.map((m, i) => (
      <p key={i} className="text-2xl font-serif font-medium leading-relaxed text-slate-800 border-l-4 border-indigo-500 pl-6 py-2 mb-6 animate-in slide-in-from-left-2 duration-300">
        {m.slice(2, -2)}
      </p>
    ));
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 pb-32 font-sans selection:bg-indigo-100">
      {statusMsg && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[90%] max-w-md px-6 py-4 rounded-2xl shadow-2xl flex items-start gap-3 animate-in slide-in-from-top-4 duration-300 ${statusMsg.type === 'error' ? 'bg-red-600 text-white' : 'bg-slate-900 text-white'}`}>
          {statusMsg.type === 'error' ? <AlertCircle className="w-5 h-5 shrink-0" /> : <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />}
          <div className="flex-1 text-xs font-bold leading-snug">{statusMsg.text}</div>
          <button onClick={() => setStatusMsg(null)} className="opacity-60"><X className="w-4 h-4" /></button>
        </div>
      )}

      <header className="bg-white/80 backdrop-blur-md sticky top-0 z-30 px-6 py-4 flex justify-between items-center border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-100">
            <Bookmark className="w-4 h-4" fill="currentColor" />
          </div>
          <h1 className="text-xl font-black italic tracking-tight">SHIORI</h1>
        </div>
        <button onClick={() => setShowSettings(true)} className="p-2 text-slate-400 hover:bg-slate-50 rounded-xl transition-all">
          <Settings className="w-5 h-5" />
        </button>
      </header>

      <main className="max-w-xl mx-auto p-5">
        {view === 'dashboard' && (
          <div className="space-y-8 animate-in fade-in duration-700">
            <div className="flex justify-between items-end px-2">
              <h2 className="text-2xl font-black italic">今日の一節</h2>
              <button onClick={() => {
                const all = books.flatMap(b => (b.quotes || []).map(q => ({ ...q, bookTitle: b.title, bookAuthor: b.author })));
                if (all.length > 0) setRandomQuote(all[Math.floor(Math.random() * all.length)]);
              }} className="p-3 bg-white border border-slate-100 rounded-2xl text-slate-400 shadow-sm active:rotate-180 transition-all duration-500">
                <RefreshCw className="w-5 h-5" />
              </button>
            </div>
            {randomQuote ? (
              <div className="bg-white rounded-[3rem] p-10 shadow-2xl shadow-indigo-100/30 border border-slate-50 min-h-[400px] flex flex-col justify-between transition-all hover:shadow-indigo-200/40">
                <div className="overflow-hidden">{renderHighlightsOnly(randomQuote.transcription)}</div>
                <div className="mt-12 pt-8 border-t border-slate-50 flex justify-between items-center">
                  <div className="max-w-[70%] text-left">
                    <h3 className="text-xl font-black text-slate-900 truncate">{randomQuote.bookTitle}</h3>
                    <p className="text-sm font-bold text-indigo-500 mt-1 uppercase tracking-wider">{randomQuote.bookAuthor}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-sm font-mono font-bold text-slate-400 italic">p.{randomQuote.pageNumber}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-64 flex flex-col items-center justify-center bg-white border-2 border-dashed rounded-[3rem] text-slate-200">
                <Book className="w-12 h-12 mb-4 opacity-10" />
                <p className="font-bold text-[10px] tracking-widest uppercase text-slate-400">記録を開始しましょう</p>
              </div>
            )}
          </div>
        )}

        {view === 'add' && (
          <div className="space-y-6 animate-in slide-in-from-bottom-8 duration-500 pb-12">
            <div className="flex items-center gap-4 px-2">
              <button onClick={() => setView('dashboard')} className="p-2 bg-white border rounded-full shadow-sm"><ChevronRight className="w-5 h-5 rotate-180" /></button>
              <h2 className="text-xl font-black">AI解析結果</h2>
            </div>
            <div className="bg-white p-8 rounded-[2.5rem] shadow-xl border border-slate-50 space-y-8">
              <div className="space-y-4">
                <select value={selectedBookId} onChange={(e) => setSelectedBookId(e.target.value)} className="w-full p-5 rounded-2xl border-2 border-slate-50 bg-slate-50 font-bold text-sm outline-none focus:border-indigo-500 transition-all appearance-none cursor-pointer">
                  <option value="new">+ 本を新規登録</option>
                  {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                </select>
                {selectedBookId === 'new' && (
                  <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
                    <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full px-5 py-4 rounded-xl border-2 border-slate-50 bg-slate-50 focus:border-indigo-500 outline-none font-bold placeholder:text-slate-300" placeholder="書名" />
                    <input type="text" value={author} onChange={(e) => setAuthor(e.target.value)} className="w-full px-5 py-4 rounded-xl border-2 border-slate-50 bg-slate-50 focus:border-indigo-500 outline-none font-medium placeholder:text-slate-300" placeholder="著者" />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase ml-2 tracking-widest">Page Number</label>
                <input type="text" value={pageNumber} onChange={(e) => setPageNumber(e.target.value)} className="w-full px-5 py-4 rounded-xl border-2 border-slate-50 bg-slate-50 outline-none text-sm font-bold placeholder:text-slate-300" placeholder="ページ数 (数字のみ推奨)" />
              </div>

              <div className="space-y-4">
                <div className="flex justify-between items-center px-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Transcription</label>
                  <button 
                    onClick={applyHighlight}
                    className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-full text-[11px] font-black shadow-lg shadow-indigo-200 active:scale-95 transition-all"
                  >
                    <Highlighter className="w-3 h-3" />
                    選択箇所をハイライト
                  </button>
                </div>
                <div className="relative group">
                  <textarea 
                    ref={textareaRef}
                    value={transcription} 
                    onChange={(e) => setTranscription(e.target.value)}
                    className="w-full px-8 py-8 rounded-[2rem] border-2 border-slate-50 bg-slate-50 h-80 focus:border-indigo-500 outline-none font-serif leading-relaxed text-lg resize-none shadow-inner"
                    placeholder="ここに文章が表示されます。大事な箇所を選択して上のボタンでハイライトしてください。"
                  />
                  <div className="absolute bottom-6 right-6 opacity-20 group-hover:opacity-100 transition-opacity">
                    <Type className="w-5 h-5 text-slate-400" />
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 text-center font-bold italic">
                  ※ 指でなぞって文字を選択し、「ハイライト」ボタンを押すと太字になります。
                </p>
              </div>

              <button onClick={saveToCollection} disabled={loading} className="w-full bg-slate-900 text-white py-6 rounded-2xl font-black shadow-2xl active:scale-95 transition-all flex items-center justify-center gap-3 disabled:opacity-50">
                {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : <Save className="w-6 h-6" />}
                保存して完了
              </button>
            </div>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 p-8 z-40 flex justify-center pointer-events-none">
        <div className="bg-slate-900/95 backdrop-blur-xl border border-white/10 rounded-[2.5rem] shadow-2xl flex justify-around items-center px-4 py-4 pointer-events-auto max-w-md w-full">
          <button onClick={() => setView('dashboard')} className={`p-4 rounded-3xl transition-all ${view === 'dashboard' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-white'}`}>
            <LayoutDashboard className="w-6 h-6" />
          </button>
          <label className="p-4 rounded-3xl bg-indigo-600 text-white shadow-lg cursor-pointer transition-all hover:scale-110 active:scale-95 flex items-center justify-center">
            <Camera className="w-7 h-7" />
            <input 
              ref={fileInputRef}
              type="file" 
              accept="image/*" 
              className="hidden" 
              onChange={handleFileSelect} 
            />
          </label>
          <button onClick={() => setView('list')} className={`p-4 rounded-3xl transition-all ${view === 'list' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-white'}`}>
            <Book className="w-6 h-6" />
          </button>
        </div>
      </nav>

      {showSettings && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-6">
          <div className="bg-white w-full max-w-sm rounded-[2.5rem] p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-200">
            <button onClick={() => setShowSettings(false)} className="absolute top-6 right-6 p-2 text-slate-300 hover:text-slate-600 transition-colors"><X className="w-5 h-5" /></button>
            <h3 className="text-xl font-black italic mb-6">連携設定</h3>
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Notion API Key</label>
                <input type="password" value={notionApiKey} onChange={(e) => setNotionApiKey(e.target.value)} className="w-full px-5 py-4 rounded-2xl bg-slate-50 border-2 border-slate-50 outline-none font-mono text-sm focus:border-indigo-500" placeholder="secret_..." />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Database ID</label>
                <input type="text" value={notionDbId} onChange={(e) => setNotionDbId(e.target.value)} className="w-full px-5 py-4 rounded-2xl bg-slate-50 border-2 border-slate-50 outline-none font-mono text-sm focus:border-indigo-500" placeholder="IDを貼り付け" />
              </div>
              <div className="flex flex-col gap-2">
                <button onClick={testNotionConnection} disabled={loading} className="w-full flex items-center justify-center gap-2 bg-indigo-50 text-indigo-600 py-4 rounded-2xl font-bold text-sm border border-indigo-100 active:scale-95 transition-all">
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                  Notionとの接続を確認
                </button>
                <button onClick={saveSettings} className="w-full bg-slate-900 text-white py-4 rounded-2xl font-black shadow-lg active:scale-95 transition-all">設定を保存</button>
              </div>
              <div className="flex items-center justify-between p-5 bg-indigo-50/50 rounded-3xl border border-indigo-50">
                <span className="text-xs font-black text-indigo-900 uppercase">Notion同期を有効化</span>
                <button onClick={() => setSyncToNotion(!syncToNotion)} className={`w-12 h-6 rounded-full transition-all relative ${syncToNotion ? 'bg-indigo-600' : 'bg-slate-300'}`}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${syncToNotion ? 'left-7' : 'left-1'}`} />
                </button>
              </div>
              <a href="https://cors-anywhere.herokuapp.com/corsdemo" target="_blank" className="flex items-center justify-center gap-2 w-full py-4 bg-white border border-slate-200 rounded-2xl text-[11px] text-indigo-600 font-bold shadow-sm hover:shadow-md transition-all">
                <ExternalLink className="w-3 h-3" />
                CORSプロキシの許可を得る
              </a>
            </div>
          </div>
        </div>
      )}

      {loading && (
        <div className="fixed inset-0 bg-white/95 backdrop-blur-3xl z-[60] flex flex-col items-center justify-center animate-in fade-in duration-300">
          <div className="relative">
            <Loader2 className="w-16 h-16 text-indigo-600 animate-spin opacity-20" />
            <div className="absolute inset-0 flex items-center justify-center">
              <Sparkles className="w-6 h-6 text-indigo-600 animate-pulse" />
            </div>
          </div>
          <p className="text-[10px] font-black text-slate-400 tracking-[0.4em] uppercase mt-4">Processing Fragment...</p>
        </div>
      )}
    </div>
  );
};

export default App;