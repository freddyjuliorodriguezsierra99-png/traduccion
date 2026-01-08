
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { SUPPORTED_LANGUAGES, TranslationRecord } from './types';
import { db } from './services/db';
import { translateText, speakText } from './services/gemini';
import { 
  Languages, 
  Volume2, 
  History, 
  Trash2, 
  ArrowRightLeft, 
  Copy, 
  Check, 
  Sparkles,
  Cloud,
  Database,
  Eraser,
  ArrowRight,
  Mic,
  MicOff,
  Download
} from 'lucide-react';

const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

const App: React.FC = () => {
  const [isStarted, setIsStarted] = useState(false);
  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('es');
  const [detectedLang, setDetectedLang] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [history, setHistory] = useState<TranslationRecord[]>([]);
  const [isCopied, setIsCopied] = useState(false);
  const [fetchType, setFetchType] = useState<'cloud' | 'local' | 'hybrid' | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const loadHistory = useCallback(async () => {
    const items = await db.getRecentHistory(20);
    setHistory(items);
  }, []);

  useEffect(() => {
    if (isStarted) loadHistory();
  }, [isStarted, loadHistory]);

  useEffect(() => {
    const handlePrompt = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    return () => window.removeEventListener('beforeinstallprompt', handlePrompt);
  }, []);

  useEffect(() => {
    if (SpeechRecognition) {
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;
      recognitionRef.current.lang = sourceLang === 'auto' ? navigator.language : sourceLang;

      recognitionRef.current.onresult = (event: any) => {
        let fullTranscript = '';
        for (let i = 0; i < event.results.length; i++) {
          fullTranscript += event.results[i][0].transcript;
        }
        setSourceText(fullTranscript);
      };

      recognitionRef.current.onerror = () => setIsListening(false);
      recognitionRef.current.onend = () => setIsListening(false);
    }
  }, [sourceLang]);

  const handleInstall = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') setInstallPrompt(null);
  };

  const toggleListening = () => {
    if (!SpeechRecognition) return alert("Navegador no compatible con dictado.");
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      setSourceText(''); 
      recognitionRef.current.start();
      setIsListening(true);
    }
  };

  const handleTranslate = async () => {
    const input = sourceText.trim();
    if (!input) return;
    
    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    }

    setIsLoading(true);
    setFetchType(null);
    setDetectedLang(null);

    try {
      let currentSource = sourceLang;
      if (sourceLang === 'auto') {
        const detection = await translateText(input.split(' ')[0], 'auto', targetLang);
        currentSource = detection.detectedSourceLang;
        setDetectedLang(currentSource);
      }

      const tokens: string[] = input.match(/[\wáéíóúñ]+|[^\w\s]|\s+/gi) || [];
      const wordsOnly: string[] = Array.from(new Set(tokens.filter(t => /[\wáéíóúñ]+/gi.test(t)).map((w: string) => w.toLowerCase())));
      
      const localCache = await db.findManyCached(wordsOnly, currentSource, targetLang);
      const missingWords: string[] = wordsOnly.filter(w => !localCache.has(w));
      let finalParts: string[] = [];
      let usedCloud = false;

      if (missingWords.length > 0) {
        usedCloud = true;
        const missingText = missingWords.join(', ');
        const response = await translateText(missingText, currentSource, targetLang);
        const translatedWords = response.translatedText.split(',').map(w => w.trim());
        
        for (let i = 0; i < missingWords.length; i++) {
          const original: string = missingWords[i];
          const translated: string = translatedWords[i] || original;
          localCache.set(original, translated);
          await db.saveTranslation({
            sourceText: original,
            translatedText: translated,
            sourceLang: currentSource,
            targetLang: targetLang,
            timestamp: Date.now()
          });
        }
      }

      tokens.forEach(token => {
        const lowerToken = token.toLowerCase();
        if (localCache.has(lowerToken)) {
          finalParts.push(localCache.get(lowerToken)!);
        } else {
          finalParts.push(token);
        }
      });

      const finalResult = finalParts.join('');
      setTranslatedText(finalResult);
      setFetchType(usedCloud ? (localCache.size > missingWords.length ? 'hybrid' : 'cloud') : 'local');

      await db.saveTranslation({
        sourceText: input,
        translatedText: finalResult,
        sourceLang: currentSource,
        targetLang: targetLang,
        timestamp: Date.now()
      });
      
      await loadHistory();
    } catch (error) {
      console.error("Translation error:", error);
      alert("Error en la conexión o traducción.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleClear = () => {
    setSourceText('');
    setTranslatedText('');
    setFetchType(null);
    setDetectedLang(null);
  };

  const handleSpeak = async (text: string, lang: string) => {
    if (!text) return;
    try {
      await speakText(text, lang);
    } catch (error) {
      console.error("Speech error:", error);
    }
  };

  const swapLanguages = () => {
    if (sourceLang === 'auto') {
      setSourceLang(targetLang);
      setTargetLang(detectedLang || 'en');
    } else {
      const prevSource = sourceLang;
      setSourceLang(targetLang);
      setTargetLang(prevSource);
    }
    const prevSourceText = sourceText;
    setSourceText(translatedText);
    setTranslatedText(prevSourceText);
    setDetectedLang(null);
  };

  const getLanguageName = (code: string) => {
    const lang = SUPPORTED_LANGUAGES.find(l => l.code === code);
    return lang ? `${lang.flag} ${lang.name}` : code.toUpperCase();
  };

  if (!isStarted) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-between p-10 text-center overflow-hidden">
        <div className="flex-1 flex flex-col items-center justify-center space-y-8 animate-in fade-in zoom-in duration-700">
          <div className="relative">
            <div className="bg-blue-600 p-7 rounded-[3rem] text-white shadow-2xl shadow-blue-200">
              <Languages size={72} />
            </div>
            <div className="absolute -top-3 -right-3 bg-amber-400 text-white p-2.5 rounded-full shadow-lg">
              <Sparkles size={24} />
            </div>
          </div>
          <div className="space-y-4">
            <h1 className="text-6xl font-black tracking-tighter text-slate-900">
              LinguoSync
            </h1>
            <p className="text-slate-500 font-medium text-xl px-4 max-w-sm">
              Traducción híbrida con memoria local inteligente.
            </p>
          </div>
        </div>

        <div className="w-full max-w-sm space-y-5 pb-8">
          <button 
            onClick={() => setIsStarted(true)}
            className="w-full bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-bold py-5 rounded-3xl shadow-xl shadow-blue-100 transition-all flex items-center justify-center gap-3 text-2xl"
          >
            Abrir App <ArrowRight size={28} />
          </button>
          
          {installPrompt && (
            <button 
              onClick={handleInstall}
              className="w-full bg-slate-100 text-slate-600 font-bold py-4 rounded-2xl transition-all flex items-center justify-center gap-2"
            >
              <Download size={20} /> Instalar en el inicio
            </button>
          )}

          <div className="pt-8 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-slate-400">Creado por</p>
            <p className="text-lg font-black text-slate-800">Freddy J. Rodriguez Sierra</p>
            <p className="text-[10px] font-medium text-slate-400">V.1.0 • Hybrid SQL-AI Engine</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <header className="bg-white/80 backdrop-blur-xl border-b sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-5 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3 active:opacity-50 transition-opacity" onClick={() => setIsStarted(false)}>
            <div className="bg-blue-600 p-2 rounded-xl text-white shadow-lg shadow-blue-100">
              <Languages size={22} />
            </div>
            <h1 className="text-xl font-black tracking-tight text-slate-800">LinguoSync</h1>
          </div>
          <button onClick={() => db.clearHistory().then(loadHistory)} className="text-slate-300 hover:text-red-500 p-2 active:scale-90 transition-all">
            <Trash2 size={24} />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto p-5 space-y-5 pb-24">
        {/* Selector de Idiomas App Style */}
        <div className="bg-white p-1 rounded-3xl shadow-sm border border-slate-100 flex items-center gap-1">
          <select 
            value={sourceLang}
            onChange={(e) => setSourceLang(e.target.value)}
            className="flex-1 bg-transparent border-none py-4 px-3 text-sm font-black focus:ring-0 outline-none appearance-none text-center text-slate-800"
          >
            {SUPPORTED_LANGUAGES.map(lang => (
              <option key={lang.code} value={lang.code}>{lang.flag} {lang.name}</option>
            ))}
          </select>
          <div className="w-px h-8 bg-slate-100"></div>
          <button onClick={swapLanguages} className="p-3 text-blue-600 active:rotate-180 transition-transform duration-500"><ArrowRightLeft size={20} /></button>
          <div className="w-px h-8 bg-slate-100"></div>
          <select 
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="flex-1 bg-transparent border-none py-4 px-3 text-sm font-black focus:ring-0 outline-none appearance-none text-center text-slate-800"
          >
            {SUPPORTED_LANGUAGES.filter(l => l.code !== 'auto').map(lang => (
              <option key={lang.code} value={lang.code}>{lang.flag} {lang.name}</option>
            ))}
          </select>
        </div>

        {/* Panel de Entrada */}
        <div className="bg-white rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-slate-100 overflow-hidden flex flex-col">
          <div className="p-5 border-b border-slate-50 flex items-center justify-between bg-slate-50/30">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Origen</span>
              {detectedLang && <span className="text-[10px] bg-blue-600 text-white font-bold px-2.5 py-1 rounded-full shadow-sm">{getLanguageName(detectedLang)}</span>}
            </div>
            <div className="flex gap-3">
              <button onClick={handleClear} className="p-2 text-slate-300 hover:text-slate-500"><Eraser size={20} /></button>
              <button onClick={toggleListening} className={`p-3 rounded-2xl transition-all ${isListening ? 'bg-red-500 text-white shadow-xl shadow-red-200 animate-pulse' : 'bg-slate-100 text-slate-600'}`}>
                {isListening ? <MicOff size={22} /> : <Mic size={22} />}
              </button>
            </div>
          </div>
          <textarea
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder={isListening ? "Escuchando voz..." : "Toca para escribir..."}
            className="w-full p-8 text-2xl min-h-[180px] resize-none outline-none text-slate-800 placeholder:text-slate-200 font-semibold leading-tight"
          />
          <div className="p-5 bg-slate-50/20 flex justify-end">
             <button 
              onClick={handleTranslate} 
              disabled={isLoading || !sourceText.trim()} 
              className="bg-blue-600 hover:bg-blue-700 active:scale-95 text-white px-10 py-4 rounded-[1.8rem] font-black shadow-2xl shadow-blue-200 flex items-center gap-3 disabled:opacity-50 transition-all text-lg"
            >
              {isLoading ? '...' : 'Traducir'} <ArrowRight size={22} />
            </button>
          </div>
        </div>

        {/* Panel de Resultado */}
        <div className="bg-white rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-slate-100 overflow-hidden flex flex-col">
          <div className="p-5 border-b border-slate-50 flex items-center justify-between bg-slate-50/30">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Traducción</span>
              {fetchType && (
                <span className={`text-[10px] px-2.5 py-1 rounded-full font-black flex items-center gap-1.5 shadow-sm ${fetchType === 'local' ? 'bg-emerald-500 text-white' : 'bg-blue-500 text-white'}`}>
                  {fetchType === 'local' ? <Database size={10} /> : <Cloud size={10} />}
                  {fetchType === 'local' ? 'Memoria' : fetchType === 'hybrid' ? 'Híbrida' : 'AI Cloud'}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <button onClick={() => { navigator.clipboard.writeText(translatedText); setIsCopied(true); setTimeout(()=>setIsCopied(false),2000); }} className="p-2.5 text-slate-300 hover:text-slate-600 active:scale-90 transition-transform">{isCopied ? <Check size={22} className="text-green-500" /> : <Copy size={22} />}</button>
              <button onClick={() => handleSpeak(translatedText, targetLang)} disabled={!translatedText} className="p-2.5 text-blue-600 disabled:opacity-20 active:scale-90 transition-transform"><Volume2 size={26} /></button>
            </div>
          </div>
          <div className="p-8 text-2xl text-slate-800 font-bold min-h-[140px] bg-slate-50/10 whitespace-pre-wrap leading-snug">
            {isLoading ? (
              <div className="space-y-3 opacity-20">
                <div className="h-5 bg-slate-400 rounded-full w-full animate-pulse"></div>
                <div className="h-5 bg-slate-400 rounded-full w-3/4 animate-pulse"></div>
              </div>
            ) : translatedText || <span className="text-slate-100 font-black italic tracking-tight">Listo para traducir</span>}
          </div>
        </div>

        {/* Historial Horizontal (App Style) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between px-2">
            <h2 className="text-xs font-black uppercase tracking-[0.3em] text-slate-400 flex items-center gap-2"><History size={16} className="text-blue-500"/> Historial Reciente</h2>
          </div>
          <div className="flex gap-4 overflow-x-auto px-1 pb-6 no-scrollbar snap-x">
            {history.map((record) => (
              <div 
                key={record.id} 
                className="flex-shrink-0 w-[75%] md:w-80 bg-white p-5 rounded-[2rem] border border-slate-100 shadow-lg shadow-slate-100 active:bg-slate-50 active:scale-[0.98] transition-all snap-center"
                onClick={() => { setSourceText(record.sourceText); setTranslatedText(record.translatedText); setSourceLang(record.sourceLang); setTargetLang(record.targetLang); setFetchType('local'); }}
              >
                <div className="flex justify-between items-center mb-4">
                  <span className="text-[10px] font-black text-blue-600 bg-blue-50 px-3 py-1 rounded-lg uppercase tracking-wider">{record.sourceLang} → {record.targetLang}</span>
                  <div className="bg-slate-50 p-1.5 rounded-full text-slate-300" onClick={(e)=>{e.stopPropagation(); handleSpeak(record.translatedText, record.targetLang);}}>
                    <Volume2 size={14} />
                  </div>
                </div>
                <p className="text-sm font-bold text-slate-800 line-clamp-2 mb-1">{record.sourceText}</p>
                <p className="text-sm font-medium text-slate-400 line-clamp-2">{record.translatedText}</p>
              </div>
            ))}
            {history.length === 0 && (
              <div className="w-full text-center p-10 border-2 border-dashed border-slate-200 rounded-[2rem] text-slate-300 font-bold text-sm">
                Aún no tienes traducciones guardadas
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="p-10 text-center bg-white border-t border-slate-100">
        <p className="text-[10px] font-black uppercase tracking-[0.5em] text-slate-300 mb-2">Desarrollado con ❤️ por</p>
        <p className="text-lg font-black text-slate-800">Freddy J. Rodriguez Sierra</p>
        <p className="text-[10px] font-bold text-blue-600 mt-2">LinguoSync AI • 2025</p>
      </footer>
    </div>
  );
};

export default App;
