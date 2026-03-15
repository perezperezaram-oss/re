'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  User, 
  signOut 
} from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  query, 
  where, 
  orderBy, 
  onSnapshot,
  Timestamp,
  serverTimestamp,
  deleteDoc,
  doc
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { getGeminiClient } from '@/lib/gemini';
import Image from 'next/image';
import { 
  Image as ImageIcon, 
  Video, 
  Plus, 
  LogOut, 
  Loader2, 
  Download, 
  Trash2,
  Sparkles,
  History,
  AlertCircle,
  Key,
  HelpCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Types ---
interface SignageAsset {
  id: string;
  userId?: string;
  type: 'image' | 'video' | 'quotation';
  prompt?: string;
  url?: string;
  createdAt: any;
  metadata?: any;
  quotationData?: QuotationData;
}

interface QuotationData {
  width: number;
  height: number;
  pixelPitch: string;
  installation: string;
  features: string[];
  totalPrice: number;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

// --- Error Handling ---
function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Main Component ---
export default function SignCraftApp() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [assets, setAssets] = useState<SignageAsset[]>([]);
  const [activeTab, setActiveTab] = useState<'quotation' | 'facade' | 'video' | 'gallery'>('quotation');
  
  // Quotation State
  const [quoteWidth, setQuoteWidth] = useState(2);
  const [quoteHeight, setQuoteHeight] = useState(1);
  const [quotePitch, setQuotePitch] = useState('P5');
  const [quoteInstallation, setQuoteInstallation] = useState('indoor');
  const [quoteFeatures, setQuoteFeatures] = useState<string[]>([]);
  const [isSavingQuote, setIsSavingQuote] = useState(false);

  // Facade State
  const [facadePrompt, setFacadePrompt] = useState('');
  const [facadeBuilding, setFacadeBuilding] = useState('Modern Office');
  const [facadePosition, setFacadePosition] = useState('Main Entrance');
  const [isGeneratingFacade, setIsGeneratingFacade] = useState(false);
  const [uploadedFacadeRef, setUploadedFacadeRef] = useState<string | null>(null);
  
  // Video Gen State
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoAspectRatio, setVideoAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [videoResolution, setVideoResolution] = useState<'720p' | '1080p'>('1080p');
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [videoStatus, setVideoStatus] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [selectedImageForVideo, setSelectedImageForVideo] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auth Effect
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // API Key Check Effect
  useEffect(() => {
    const checkKey = async () => {
      if (typeof window !== 'undefined' && (window as any).aistudio) {
        const selected = await (window as any).aistudio.hasSelectedApiKey();
        setHasApiKey(selected);
      }
    };
    checkKey();
  }, []);

  // Assets Subscription Effect
  useEffect(() => {
    if (!user) {
      setAssets([]);
      return;
    }

    const qQuotes = query(collection(db, 'quotations'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'));
    const qFacades = query(collection(db, 'facades'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'));
    const qVideos = query(collection(db, 'videos'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'));

    const unsubQuotes = onSnapshot(qQuotes, (s) => {
      const items = s.docs.map(d => ({ 
        id: d.id, 
        type: 'quotation', 
        createdAt: d.data().createdAt,
        quotationData: d.data() as QuotationData 
      } as SignageAsset));
      setAssets(prev => {
        const other = prev.filter(a => a.type !== 'quotation');
        return [...other, ...items].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      });
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'quotations'));

    const unsubFacades = onSnapshot(qFacades, (s) => {
      const items = s.docs.map(d => ({ 
        id: d.id, 
        type: 'image', 
        url: d.data().imageUrl, 
        prompt: d.data().prompt,
        createdAt: d.data().createdAt 
      } as SignageAsset));
      setAssets(prev => {
        const other = prev.filter(a => a.type !== 'image');
        return [...other, ...items].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      });
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'facades'));

    const unsubVideos = onSnapshot(qVideos, (s) => {
      const items = s.docs.map(d => ({ 
        id: d.id, 
        type: 'video', 
        url: d.data().videoUrl, 
        prompt: d.data().prompt,
        createdAt: d.data().createdAt 
      } as SignageAsset));
      setAssets(prev => {
        const other = prev.filter(a => a.type !== 'video');
        return [...other, ...items].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      });
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'videos'));

    return () => {
      unsubQuotes();
      unsubFacades();
      unsubVideos();
    };
  }, [user]);

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error('Login error:', error);
    }
  };

  const handleLogout = () => signOut(auth);

  const handleOpenKeyDialog = async () => {
    if (typeof window !== 'undefined' && (window as any).aistudio) {
      setApiError(null);
      await (window as any).aistudio.openSelectKey();
      setHasApiKey(true);
    }
  };

  const handleDownload = async (asset: SignageAsset) => {
    try {
      setDownloadingId(asset.id);
      if (asset.type === 'image') {
        const a = document.createElement('a');
        a.href = asset.url!;
        a.download = `signcraft-${asset.id}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else if (asset.type === 'video') {
        const apiKey = process.env.API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';
        const response = await fetch(asset.url!, {
          method: 'GET',
          headers: {
            'x-goog-api-key': apiKey,
          },
        });
        if (!response.ok) throw new Error('Failed to fetch video');
        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `signcraft-${asset.id}.mp4`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(blobUrl);
      }
    } catch (error) {
      console.error('Download failed:', error);
      setApiError('Failed to download asset. Please try again.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (asset: SignageAsset) => {
    try {
      let collectionName = 'assets';
      if (asset.type === 'quotation') collectionName = 'quotations';
      else if (asset.type === 'image') collectionName = 'facades';
      else if (asset.type === 'video') collectionName = 'videos';
      
      await deleteDoc(doc(db, collectionName, asset.id));
    } catch (error) {
      console.error('Delete failed:', error);
      handleFirestoreError(error, OperationType.DELETE, `${asset.type}s/${asset.id}`);
    }
  };

  const calculatePrice = () => {
    const PIXEL_PITCH_FACTORS: Record<string, number> = {
      P2: 1.8, P3: 1.5, P4: 1.2, P5: 1.0, P6: 0.85, P8: 0.7, P10: 0.6
    };
    const INSTALLATION_FACTORS: Record<string, number> = {
      indoor: 1.0, outdoor: 1.3, 'semi-outdoor': 1.15
    };
    const FEATURE_MULTIPLIERS: Record<string, number> = {
      'High Brightness': 1.2, 'Front Access': 1.15, 'Curved Design': 1.25, 'Ultra Thin': 1.1
    };

    const area = quoteWidth * quoteHeight;
    const basePricePerSqm = 1500; // Base price in USD
    
    let price = area * basePricePerSqm;
    price *= (PIXEL_PITCH_FACTORS[quotePitch] || 1);
    price *= (INSTALLATION_FACTORS[quoteInstallation] || 1);
    
    quoteFeatures.forEach(feature => {
      price *= (FEATURE_MULTIPLIERS[feature] || 1);
    });

    return Math.round(price);
  };

  const saveQuotation = async () => {
    if (!user) return;
    setIsSavingQuote(true);
    try {
      const totalPrice = calculatePrice();
      await addDoc(collection(db, 'quotations'), {
        userId: user.uid,
        width: quoteWidth,
        height: quoteHeight,
        pixelPitch: quotePitch,
        installation: quoteInstallation,
        features: quoteFeatures,
        totalPrice,
        createdAt: serverTimestamp()
      });
      setActiveTab('gallery');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'quotations');
    } finally {
      setIsSavingQuote(false);
    }
  };

  const generateFacade = async () => {
    if (!user) return;
    setIsGeneratingFacade(true);
    try {
      const ai = getGeminiClient();
      const prompt = `LED Signage visualization on a ${facadeBuilding} at the ${facadePosition}. ${facadePrompt}. Professional architectural photography, high detail, realistic lighting.`;
      
      const contents: any = {
        parts: [{ text: prompt }]
      };

      if (uploadedFacadeRef) {
        const base64Data = uploadedFacadeRef.split(',')[1];
        contents.parts.unshift({
          inlineData: {
            data: base64Data,
            mimeType: 'image/png'
          }
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-image-preview',
        contents: [contents],
        config: {
          imageConfig: {
            imageSize: '1K',
            aspectRatio: '16:9'
          }
        }
      });

      let imageUrl = '';
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          imageUrl = `data:image/png;base64,${part.inlineData.data}`;
          break;
        }
      }

      if (imageUrl) {
        await addDoc(collection(db, 'facades'), {
          userId: user.uid,
          buildingType: facadeBuilding,
          ledPosition: facadePosition,
          imageUrl,
          prompt,
          createdAt: serverTimestamp()
        });
        setFacadePrompt('');
        setUploadedFacadeRef(null);
        setActiveTab('gallery');
      }
    } catch (error: any) {
      console.error('Facade generation error:', error);
      setApiError(error.message || 'Failed to generate facade');
    } finally {
      setIsGeneratingFacade(false);
    }
  };

  const generateVideo = async () => {
    if (!user) return;
    setIsGeneratingVideo(true);
    setVideoStatus('Initializing video generation...');
    
    try {
      const ai = getGeminiClient();
      
      const videoConfig: any = {
        model: 'veo-3.1-fast-generate-preview',
        prompt: videoPrompt ? `Cinematic signage animation: ${videoPrompt}` : 'Cinematic signage animation with subtle camera movement',
        config: {
          numberOfVideos: 1,
          resolution: videoResolution,
          aspectRatio: videoAspectRatio
        }
      };

      // If an image is selected, use it as the starting frame
      if (selectedImageForVideo) {
        const base64Data = selectedImageForVideo.split(',')[1];
        videoConfig.image = {
          imageBytes: base64Data,
          mimeType: 'image/png'
        };
      }

      let operation = await ai.models.generateVideos(videoConfig);

      while (!operation.done) {
        setVideoStatus('Generating video frames... this may take a few minutes.');
        await new Promise(resolve => setTimeout(resolve, 10000));
        operation = await ai.operations.getVideosOperation({ operation });
      }

      const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
      if (downloadLink) {
        await addDoc(collection(db, 'videos'), {
          userId: user.uid,
          prompt: videoPrompt || 'Signage Animation',
          videoUrl: downloadLink,
          duration: 10,
          aspectRatio: videoAspectRatio,
          createdAt: serverTimestamp()
        });
        setVideoPrompt('');
        setSelectedImageForVideo(null);
        setActiveTab('gallery');
      }
    } catch (error: any) {
      console.error('Video generation error:', error);
      const errorMsg = error.message || String(error);
      if (errorMsg.includes('Requested entity was not found') || errorMsg.includes('403') || errorMsg.includes('permission')) {
        setHasApiKey(false);
        setApiError('The selected API key does not have permission for Veo. Please ensure you are using a key from a PAID Google Cloud project.');
      } else {
        setApiError(errorMsg);
      }
    } finally {
      setIsGeneratingVideo(false);
      setVideoStatus('');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <Loader2 className="w-8 h-8 animate-spin text-stone-400" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-stone-50">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full text-center space-y-8"
        >
          <div className="space-y-2">
            <h1 className="text-5xl font-light tracking-tight text-stone-900">SignCraft Pro</h1>
            <p className="text-stone-500 font-light italic">Professional AI Signage Studio</p>
          </div>
          
          <div className="aspect-square relative rounded-3xl overflow-hidden bg-stone-200 shadow-2xl">
            <Image 
              src="https://picsum.photos/seed/signage/800/800" 
              alt="Signage Preview"
              fill
              className="object-cover opacity-80 grayscale"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-stone-900/60 to-transparent" />
          </div>

          <button
            onClick={handleLogin}
            className="w-full py-4 bg-stone-900 text-stone-50 rounded-2xl font-medium hover:bg-stone-800 transition-all flex items-center justify-center gap-2"
          >
            <Sparkles className="w-5 h-5" />
            Enter Studio with Google
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-80 bg-white border-r border-stone-200 p-6 flex flex-col gap-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">SignCraft</h2>
            <p className="text-xs text-stone-400 uppercase tracking-widest font-bold">Pro Edition</p>
          </div>
          <button onClick={handleLogout} className="p-2 text-stone-400 hover:text-stone-900 transition-colors">
            <LogOut className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex flex-col gap-2">
          <button
            onClick={() => setActiveTab('quotation')}
            className={`flex items-center gap-3 p-3 rounded-xl transition-all ${activeTab === 'quotation' ? 'bg-stone-900 text-stone-50' : 'hover:bg-stone-100 text-stone-600'}`}
          >
            <History className="w-5 h-5" />
            <span className="font-medium">Cotizador</span>
          </button>
          <button
            onClick={() => setActiveTab('facade')}
            className={`flex items-center gap-3 p-3 rounded-xl transition-all ${activeTab === 'facade' ? 'bg-stone-900 text-stone-50' : 'hover:bg-stone-100 text-stone-600'}`}
          >
            <ImageIcon className="w-5 h-5" />
            <span className="font-medium">Render de Fachada</span>
          </button>
          <button
            onClick={() => setActiveTab('video')}
            className={`flex items-center gap-3 p-3 rounded-xl transition-all ${activeTab === 'video' ? 'bg-stone-900 text-stone-50' : 'hover:bg-stone-100 text-stone-600'}`}
          >
            <Video className="w-5 h-5" />
            <span className="font-medium">Generador de Vídeo</span>
          </button>
          <button
            onClick={() => setActiveTab('gallery')}
            className={`flex items-center gap-3 p-3 rounded-xl transition-all ${activeTab === 'gallery' ? 'bg-stone-900 text-stone-50' : 'hover:bg-stone-100 text-stone-600'}`}
          >
            <Sparkles className="w-5 h-5" />
            <span className="font-medium">Historial</span>
          </button>
        </nav>

        <div className="mt-auto p-4 bg-stone-50 rounded-2xl border border-stone-100">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full bg-stone-200 overflow-hidden relative">
              {user.photoURL && (
                <Image 
                  src={user.photoURL} 
                  alt={user.displayName || ''} 
                  fill
                  className="object-cover"
                  referrerPolicy="no-referrer"
                />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{user.displayName}</p>
              <p className="text-xs text-stone-400 truncate">{user.email}</p>
            </div>
          </div>
          {!hasApiKey && (
            <button 
              onClick={handleOpenKeyDialog}
              className="w-full py-2 bg-amber-50 text-amber-700 text-xs font-bold rounded-lg border border-amber-100 flex items-center justify-center gap-2 hover:bg-amber-100 transition-colors"
            >
              <Key className="w-3 h-3" />
              SETUP VEO KEY
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-12 overflow-y-auto bg-stone-50">
        <AnimatePresence mode="wait">
          {activeTab === 'quotation' && (
            <motion.div
              key="quotation"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-3xl mx-auto space-y-8"
            >
              <div className="space-y-2">
                <h2 className="text-3xl font-light tracking-tight">Generador de Presupuestos</h2>
                <p className="text-stone-500">Calcula el costo de tu proyecto LED de forma instantánea.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-6 bg-white p-8 rounded-3xl shadow-sm border border-stone-200">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Ancho (m)</label>
                      <input 
                        type="number" 
                        value={quoteWidth} 
                        onChange={(e) => setQuoteWidth(Number(e.target.value))}
                        className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Alto (m)</label>
                      <input 
                        type="number" 
                        value={quoteHeight} 
                        onChange={(e) => setQuoteHeight(Number(e.target.value))}
                        className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Pixel Pitch</label>
                    <div className="grid grid-cols-4 gap-2">
                      {['P2', 'P3', 'P4', 'P5', 'P6', 'P8', 'P10'].map(p => (
                        <button
                          key={p}
                          onClick={() => setQuotePitch(p)}
                          className={`py-2 text-xs rounded-lg border transition-all ${quotePitch === p ? 'bg-stone-900 text-stone-50' : 'bg-white border-stone-200'}`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Instalación</label>
                    <div className="grid grid-cols-3 gap-2">
                      {['indoor', 'outdoor', 'semi-outdoor'].map(i => (
                        <button
                          key={i}
                          onClick={() => setQuoteInstallation(i)}
                          className={`py-2 text-xs rounded-lg border transition-all capitalize ${quoteInstallation === i ? 'bg-stone-900 text-stone-50' : 'bg-white border-stone-200'}`}
                        >
                          {i}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Características</label>
                    <div className="grid grid-cols-2 gap-2">
                      {['High Brightness', 'Front Access', 'Curved Design', 'Ultra Thin'].map(f => (
                        <button
                          key={f}
                          onClick={() => setQuoteFeatures(prev => prev.includes(f) ? prev.filter(x => x !== f) : [...prev, f])}
                          className={`py-2 text-[10px] rounded-lg border transition-all ${quoteFeatures.includes(f) ? 'bg-stone-900 text-stone-50' : 'bg-white border-stone-200'}`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={saveQuotation}
                    disabled={isSavingQuote}
                    className="w-full py-4 bg-stone-900 text-stone-50 rounded-2xl font-medium hover:bg-stone-800 transition-all flex items-center justify-center gap-2"
                  >
                    {isSavingQuote ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                    Guardar Presupuesto
                  </button>
                </div>

                <div className="bg-stone-900 text-stone-50 p-8 rounded-3xl flex flex-col justify-between">
                  <div className="space-y-6">
                    <h3 className="text-xl font-light">Resumen del Costo</h3>
                    <div className="space-y-4">
                      <div className="flex justify-between text-sm opacity-60">
                        <span>Dimensiones</span>
                        <span>{quoteWidth}m x {quoteHeight}m</span>
                      </div>
                      <div className="flex justify-between text-sm opacity-60">
                        <span>Área Total</span>
                        <span>{(quoteWidth * quoteHeight).toFixed(2)} m²</span>
                      </div>
                      <div className="flex justify-between text-sm opacity-60">
                        <span>Pixel Pitch</span>
                        <span>{quotePitch}</span>
                      </div>
                      <div className="flex justify-between text-sm opacity-60">
                        <span>Tipo Instalación</span>
                        <span className="capitalize">{quoteInstallation}</span>
                      </div>
                    </div>
                  </div>
                  <div className="pt-8 border-t border-white/10">
                    <p className="text-xs uppercase tracking-widest opacity-40 mb-1">Precio Estimado</p>
                    <p className="text-5xl font-light">${calculatePrice().toLocaleString()}</p>
                    <p className="text-[10px] opacity-40 mt-4">* Los precios son aproximados y pueden variar según el fabricante.</p>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'facade' && (
            <motion.div
              key="facade"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-3xl mx-auto space-y-8"
            >
              <div className="space-y-2">
                <h2 className="text-3xl font-light tracking-tight">Render de Fachada</h2>
                <p className="text-stone-500">Visualiza cómo se verá tu pantalla LED en un entorno real.</p>
              </div>

              <div className="space-y-6 bg-white p-8 rounded-3xl shadow-sm border border-stone-200">
                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Tipo de Edificio</label>
                    <select 
                      value={facadeBuilding}
                      onChange={(e) => setFacadeBuilding(e.target.value)}
                      className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl outline-none"
                    >
                      <option>Modern Office</option>
                      <option>Shopping Mall</option>
                      <option>Stadium</option>
                      <option>Retail Store</option>
                      <option>Airport</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Posición del LED</label>
                    <select 
                      value={facadePosition}
                      onChange={(e) => setFacadePosition(e.target.value)}
                      className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl outline-none"
                    >
                      <option>Main Entrance</option>
                      <option>Rooftop</option>
                      <option>Side Wall</option>
                      <option>Window Display</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Imagen de Referencia (Opcional)</label>
                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full h-32 border-2 border-dashed border-stone-200 rounded-2xl flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-stone-400 transition-all overflow-hidden"
                  >
                    {uploadedFacadeRef ? (
                      <Image src={uploadedFacadeRef} alt="Ref" fill className="object-cover" />
                    ) : (
                      <>
                        <Plus className="w-6 h-6 text-stone-400" />
                        <span className="text-xs text-stone-400">Sube una foto de tu fachada</span>
                      </>
                    )}
                  </div>
                  <input type="file" ref={fileInputRef} onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onloadend = () => setUploadedFacadeRef(reader.result as string);
                      reader.readAsDataURL(file);
                    }
                  }} className="hidden" />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Detalles Adicionales</label>
                  <textarea
                    value={facadePrompt}
                    onChange={(e) => setFacadePrompt(e.target.value)}
                    placeholder="Describe el estilo, la iluminación o el contenido de la pantalla..."
                    className="w-full h-24 p-4 bg-stone-50 border border-stone-200 rounded-2xl outline-none resize-none"
                  />
                </div>

                <button
                  onClick={generateFacade}
                  disabled={isGeneratingFacade}
                  className="w-full py-4 bg-stone-900 text-stone-50 rounded-2xl font-medium hover:bg-stone-800 transition-all flex items-center justify-center gap-2"
                >
                  {isGeneratingFacade ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                  Generar Visualización
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'video' && (
            <motion.div
              key="video"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-3xl mx-auto space-y-8"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-3xl font-light tracking-tight">Generador de Vídeo</h2>
                  <div 
                    title="La API Key de Veo debe ser de un proyecto de Google Cloud con FACTURACIÓN ACTIVA (PAID)." 
                    className="cursor-help text-stone-400 hover:text-stone-600 transition-colors"
                  >
                    <HelpCircle className="w-5 h-5" />
                  </div>
                </div>
                <p className="text-stone-500">Crea animaciones impactantes para tus pantallas LED.</p>
              </div>

              {!hasApiKey ? (
                <div className="bg-amber-50 border border-amber-200 p-8 rounded-3xl flex flex-col items-center text-center gap-4">
                  <Key className="w-12 h-12 text-amber-500" />
                  <div className="space-y-1">
                    <h3 className="text-xl font-semibold text-amber-900">API Key Requerida</h3>
                    <p className="text-xs text-amber-700 flex items-center justify-center gap-1">
                      Debe ser de un proyecto de Google Cloud con facturación activa
                      <span title="Los modelos de Veo requieren una cuenta de Google Cloud con facturación habilitada (Paid Project)." className="cursor-help">
                        <HelpCircle className="w-3 h-3" />
                      </span>
                    </p>
                  </div>
                  <button onClick={handleOpenKeyDialog} className="px-8 py-3 bg-amber-600 text-white rounded-xl">Configurar Clave</button>
                </div>
              ) : (
                <div className="space-y-6 bg-white p-8 rounded-3xl shadow-sm border border-stone-200">
                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Seleccionar Imagen de Fachada</label>
                    <div className="flex gap-4 overflow-x-auto pb-2 scrollbar-hide">
                      {assets.filter(a => a.type === 'image').map(a => (
                        <button
                          key={a.id}
                          onClick={() => setSelectedImageForVideo(a.url!)}
                          className={`flex-shrink-0 w-24 h-24 rounded-xl overflow-hidden border-2 transition-all ${selectedImageForVideo === a.url ? 'border-stone-900 ring-2 ring-stone-900 ring-offset-2' : 'border-transparent opacity-60'}`}
                        >
                          <Image src={a.url!} alt="Ref" fill className="object-cover" />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Descripción del Movimiento</label>
                    <textarea
                      value={videoPrompt}
                      onChange={(e) => setVideoPrompt(e.target.value)}
                      placeholder="Ej: Cámara lenta acercándose a la pantalla, luces de la ciudad reflejándose..."
                      className="w-full h-32 p-4 bg-stone-50 border border-stone-200 rounded-2xl outline-none resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Relación de Aspecto</label>
                      <div className="grid grid-cols-2 gap-2">
                        {['16:9', '9:16'].map(r => (
                          <button
                            key={r}
                            onClick={() => setVideoAspectRatio(r as any)}
                            className={`py-2 text-xs rounded-lg border transition-all ${videoAspectRatio === r ? 'bg-stone-900 text-stone-50' : 'bg-white border-stone-200'}`}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold uppercase tracking-widest text-stone-400">Resolución</label>
                      <div className="grid grid-cols-2 gap-2">
                        {['720p', '1080p'].map(r => (
                          <button
                            key={r}
                            onClick={() => setVideoResolution(r as any)}
                            className={`py-2 text-xs rounded-lg border transition-all ${videoResolution === r ? 'bg-stone-900 text-stone-50' : 'bg-white border-stone-200'}`}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={generateVideo}
                    disabled={isGeneratingVideo}
                    className="w-full py-4 bg-stone-900 text-stone-50 rounded-2xl font-medium hover:bg-stone-800 transition-all flex items-center justify-center gap-2"
                  >
                    {isGeneratingVideo ? <Loader2 className="w-5 h-5 animate-spin" /> : <Video className="w-5 h-5" />}
                    Generar Animación
                  </button>
                  {videoStatus && <p className="text-center text-xs text-stone-400 animate-pulse">{videoStatus}</p>}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'gallery' && (
            <motion.div
              key="gallery"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-8"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-3xl font-light tracking-tight">Historial de Proyectos</h2>
                <span className="text-xs font-bold uppercase tracking-widest text-stone-400">{assets.length} Elementos</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {assets.map((asset) => (
                  <div key={asset.id} className="group bg-white rounded-3xl overflow-hidden border border-stone-200 shadow-sm hover:shadow-xl transition-all">
                    <div className="aspect-video relative bg-stone-100">
                      {asset.type === 'quotation' ? (
                        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-stone-900 text-stone-50">
                          <History className="w-8 h-8 mb-2 opacity-40" />
                          <p className="text-lg font-light">Presupuesto</p>
                          <p className="text-2xl font-semibold">${asset.quotationData?.totalPrice?.toLocaleString()}</p>
                          <p className="text-[10px] opacity-40 mt-2">{asset.quotationData?.width}m x {asset.quotationData?.height}m - {asset.quotationData?.pixelPitch}</p>
                        </div>
                      ) : asset.type === 'image' ? (
                        <Image src={asset.url!} alt="Facade" fill className="object-cover" />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-stone-900 text-stone-50">
                          <Video className="w-8 h-8 mb-2 opacity-40" />
                          <p className="text-xs font-medium">Animación Veo</p>
                          <a href={asset.url} target="_blank" rel="noopener noreferrer" className="mt-4 px-4 py-2 bg-white/10 rounded-lg text-[10px]">Ver Vídeo</a>
                        </div>
                      )}
                      
                      <div className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => handleDelete(asset)} className="p-2 bg-white/90 rounded-lg text-red-600"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </div>
                    <div className="p-4">
                      <p className="text-xs text-stone-500 truncate">{asset.prompt || 'Sin descripción'}</p>
                      <p className="text-[10px] text-stone-300 mt-2">{asset.createdAt?.toDate?.().toLocaleString() || 'Reciente'}</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
