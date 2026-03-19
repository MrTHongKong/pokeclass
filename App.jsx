import React, { useState, useEffect } from 'react';
import { Plus, Minus, UserPlus, Trophy, Star, Trash2, Award, Sparkles, Target, MessageSquare, Loader2, X } from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot } from 'firebase/firestore';

// --- Firebase Initialization ---
// Note: These global variables are expected to be provided by the environment
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// --- Configuration & Constants ---
const THRESHOLDS = [
  { min: 0, max: 9, stage: 0, name: 'Egg' },
  { min: 10, max: 24, stage: 1, name: 'Basic' },
  { min: 25, max: 49, stage: 2, name: 'Stage 1' },
  { min: 50, max: Infinity, stage: 3, name: 'Stage 2 (Max)' }
];

const POKEMON_LINES = {
  grass: { 
    label: 'Grass Starter', 
    stages: [1, 2, 3], // Bulbasaur, Ivysaur, Venusaur
    theme: 'bg-gradient-to-br from-green-400 to-emerald-600',
    bar: 'bg-green-500'
  },
  fire: { 
    label: 'Fire Starter', 
    stages: [4, 5, 6], // Charmander, Charmeleon, Charizard
    theme: 'bg-gradient-to-br from-orange-400 to-red-600',
    bar: 'bg-red-500'
  },
  water: { 
    label: 'Water Starter', 
    stages: [7, 8, 9], // Squirtle, Wartortle, Blastoise
    theme: 'bg-gradient-to-br from-cyan-400 to-blue-600',
    bar: 'bg-blue-500'
  },
  electric: { 
    label: 'Electric Starter', 
    stages: [172, 25, 26], // Pichu, Pikachu, Raichu
    theme: 'bg-gradient-to-br from-yellow-300 to-yellow-500',
    bar: 'bg-yellow-400'
  },
  fairy: {
    label: 'Fairy Starter',
    stages: [175, 176, 468], // Togepi, Togetic, Togekiss
    theme: 'bg-gradient-to-br from-pink-400 to-rose-500',
    bar: 'bg-pink-500'
  }
};

// --- Helper Components ---
const EggSVG = () => (
  <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-lg mx-auto transform transition-transform hover:scale-105 hover:rotate-3">
    <ellipse cx="50" cy="55" rx="35" ry="42" fill="#f8f9fa" stroke="#cbd5e1" strokeWidth="3"/>
    <path d="M 22 50 Q 35 35 50 50 T 78 50" fill="none" stroke="#4ade80" strokeWidth="5" strokeLinecap="round"/>
    <path d="M 25 70 Q 40 55 55 70 T 75 70" fill="none" stroke="#f87171" strokeWidth="5" strokeLinecap="round"/>
    <circle cx="50" cy="25" r="4" fill="#60a5fa" />
    <circle cx="35" cy="80" r="3" fill="#60a5fa" />
    <circle cx="65" cy="80" r="5" fill="#facc15" />
  </svg>
);

// --- Gemini API Helper ---
const generateWithGemini = async (prompt, systemInstruction) => {
  const apiKey = ""; // API key is provided by the execution environment
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;
  
  let retries = 5;
  let delay = 1000;
  
  while (retries > 0) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          systemInstruction: { parts: [{ text: systemInstruction }] }
        })
      });
      if (!response.ok) throw new Error("API Error");
      const data = await response.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || "No response generated.";
    } catch (error) {
      retries--;
      if (retries === 0) return "Oops! The Rotom Phone lost connection. Please try again!";
      await new Promise(res => setTimeout(res, delay));
      delay *= 2;
    }
  }
};

export default function App() {
  // --- State ---
  const [students, setStudents] = useState([]);
  const [user, setUser] = useState(null);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentLine, setNewStudentLine] = useState('fire');
  const [evolvingStudent, setEvolvingStudent] = useState(null);
  const [selectedStudentId, setSelectedStudentId] = useState(null);

  // Gemini specific state
  const [dailyQuest, setDailyQuest] = useState(null);
  const [isGeneratingQuest, setIsGeneratingQuest] = useState(false);
  const [studentMessages, setStudentMessages] = useState({});
  const [generatingMessageId, setGeneratingMessageId] = useState(null);

  // --- Firebase Sync Effects ---
  useEffect(() => {
    const initAuth = async () => {
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        await signInWithCustomToken(auth, __initial_auth_token);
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
    const studentsRef = collection(db, 'artifacts', appId, 'users', user.uid, 'students');
    const unsubscribe = onSnapshot(studentsRef, (snapshot) => {
      const loadedStudents = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      loadedStudents.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      setStudents(loadedStudents);
    }, (error) => {
      console.error("Firestore error:", error);
    });
    return () => unsubscribe();
  }, [user]);

  // --- Logic ---
  const getStageInfo = (points) => {
    return THRESHOLDS.find(t => points >= t.min && points <= t.max);
  };

  const getSpriteUrl = (lineKey, stage) => {
    if (stage === 0) return null;
    const pokemonId = POKEMON_LINES[lineKey].stages[stage - 1];
    return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${pokemonId}.png`;
  };

  const calculateProgress = (points, currentStageInfo) => {
    if (currentStageInfo.stage === 3) return 100;
    const min = currentStageInfo.min;
    const max = currentStageInfo.max;
    return ((points - min) / (max - min + 1)) * 100;
  };

  const handleAddStudent = async (e) => {
    e.preventDefault();
    if (!newStudentName.trim() || !user) return;
    
    const newId = Date.now().toString();
    const studentRef = doc(db, 'artifacts', appId, 'users', user.uid, 'students', newId);
    
    await setDoc(studentRef, {
      name: newStudentName.trim(),
      line: newStudentLine,
      points: 0,
      createdAt: Date.now()
    });
    
    setNewStudentName('');
  };

  const updatePoints = async (id, delta) => {
    if (!user) return;

    const student = students.find(s => s.id === id);
    if (!student) return;

    const newPoints = Math.max(0, student.points + delta);
    const oldStage = getStageInfo(student.points).stage;
    const newStageInfo = getStageInfo(newPoints);
    
    if (newStageInfo.stage > oldStage) {
      setEvolvingStudent({ ...student, points: newPoints, stageInfo: newStageInfo });
    }

    const studentRef = doc(db, 'artifacts', appId, 'users', user.uid, 'students', id);
    await setDoc(studentRef, { ...student, points: newPoints }, { merge: true });
  };

  const removeStudent = async (id) => {
    if (!user) return;
    const studentRef = doc(db, 'artifacts', appId, 'users', user.uid, 'students', id);
    await deleteDoc(studentRef);
  };

  // --- Gemini API Calls ---
  const handleGenerateDailyQuest = async () => {
    setIsGeneratingQuest(true);
    const systemPrompt = "You are Professor Oak. You are helping a teacher manage a classroom.";
    const userPrompt = "Generate a short, fun, 1-2 sentence classroom behavior mission for the students today. Theme it around Pokémon training. Example: 'Train your focus like an Alakazam! Try to read quietly for 15 minutes today.' Make it enthusiastic and actionable.";
    
    const response = await generateWithGemini(userPrompt, systemPrompt);
    setDailyQuest(response);
    setIsGeneratingQuest(false);
  };

  const handleGeneratePraise = async (student) => {
    setGeneratingMessageId(student.id);
    const stageInfo = getStageInfo(student.points);
    const systemPrompt = "You are Professor Oak, enthusiastically encouraging a young student.";
    const userPrompt = `Generate a very short (maximum 2 sentences) encouraging message for a student named ${student.name}. They have earned ${student.points} good behavior points. Their partner is a ${POKEMON_LINES[student.line].label} (currently in the ${stageInfo.name} stage). Keep it enthusiastic and mention their specific Pokemon type to hype them up!`;
    
    const response = await generateWithGemini(userPrompt, systemPrompt);
    setStudentMessages(prev => ({ ...prev, [student.id]: response }));
    setGeneratingMessageId(null);
  };

  const selectedStudent = students.find(s => s.id === selectedStudentId);

  // --- Render ---
  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-100 via-purple-100 to-pink-100 p-4 sm:p-8 font-sans text-slate-800">
      
      <header className="max-w-6xl mx-auto mb-8 text-center bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
        <div className="flex justify-center items-center gap-3 mb-2">
          <Award className="w-10 h-10 text-yellow-500" />
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">PokéClass Behavior Manager</h1>
          <Award className="w-10 h-10 text-yellow-500" />
        </div>
        <p className="text-slate-500 font-medium">Award points for good behavior to help your students' companions evolve!</p>
      </header>

      <section className="max-w-6xl mx-auto mb-10 bg-white p-6 rounded-2xl shadow-md border-t-4 border-t-indigo-500">
        <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-indigo-500" /> Add New Student
        </h2>
        <form onSubmit={handleAddStudent} className="flex flex-col sm:flex-row gap-4 items-end">
          <div className="flex-1 w-full">
            <label className="block text-sm font-semibold text-slate-600 mb-1">Student Name</label>
            <input 
              type="text" 
              value={newStudentName}
              onChange={(e) => setNewStudentName(e.target.value)}
              placeholder="e.g. Ash Ketchum" 
              className="w-full p-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-indigo-400 focus:outline-none"
            />
          </div>
          <div className="flex-1 w-full">
            <label className="block text-sm font-semibold text-slate-600 mb-1">Select Starter</label>
            <select 
              value={newStudentLine}
              onChange={(e) => setNewStudentLine(e.target.value)}
              className="w-full p-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-indigo-400 focus:outline-none bg-white"
            >
              {Object.entries(POKEMON_LINES).map(([key, data]) => (
                <option key={key} value={key}>{data.label}</option>
              ))}
            </select>
          </div>
          <button 
            type="submit" 
            className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-6 rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            <Plus className="w-5 h-5" /> Add Student
        </button>
        </form>
      </section>

      <section className="max-w-6xl mx-auto mb-10">
        <div className="bg-gradient-to-r from-indigo-500 to-purple-600 rounded-2xl p-1 shadow-md">
          <div className="bg-white rounded-xl p-6 h-full flex flex-col sm:flex-row items-center gap-6">
            <div className="flex-shrink-0 bg-indigo-100 p-4 rounded-full">
              <Target className="w-8 h-8 text-indigo-600" />
            </div>
            <div className="flex-1 text-center sm:text-left">
              <h2 className="text-xl font-bold text-slate-800 mb-2">Professor Oak's Daily Mission</h2>
              {dailyQuest ? (
                <p className="text-lg text-indigo-900 font-medium italic">"{dailyQuest}"</p>
              ) : (
                <p className="text-slate-500">No mission set for today yet. Get a new goal from the Professor!</p>
              )}
            </div>
            <button 
              onClick={handleGenerateDailyQuest}
              disabled={isGeneratingQuest}
              className="flex items-center gap-2 bg-purple-100 hover:bg-purple-200 text-purple-700 font-bold py-3 px-6 rounded-xl transition-colors disabled:opacity-50 min-w-[200px] justify-center"
            >
              {isGeneratingQuest ? (
              <><Loader2 className="w-5 h-5 animate-spin" /> Consulting...</>
            ) : (
              <><Sparkles className="w-5 h-5" /> ✨ Generate Mission</>
            )}
          </button>
        </div>
      </div>
    </section>

    <main className="max-w-7xl mx-auto bg-white/40 p-4 sm:p-6 rounded-3xl backdrop-blur-md border border-white/60 shadow-xl mb-10">
      {students.length === 0 ? (
        <div className="text-center py-16 bg-white/80 rounded-2xl border-dashed border-2 border-slate-300 text-slate-500">
          <Trophy className="w-16 h-16 mx-auto mb-4 text-slate-300" />
          <h3 className="text-xl font-bold text-slate-600">No students yet</h3>
          <p>Use the form above to add your first student!</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 gap-3 sm:gap-4 lg:gap-5">
          {students.map(student => {
            const stageInfo = getStageInfo(student.points);
            const theme = POKEMON_LINES[student.line];
            const spriteUrl = getSpriteUrl(student.line, stageInfo.stage);
            
            return (
              <button 
                key={student.id} 
                onClick={() => setSelectedStudentId(student.id)}
                className={`relative group flex flex-col items-center p-2 sm:p-3 rounded-2xl shadow-md border-4 border-white ${theme.theme} transition-all duration-200 hover:scale-110 hover:z-10 hover:shadow-2xl focus:outline-none focus:ring-4 focus:ring-indigo-300`}
              >
                <div className="absolute -top-3 -right-3 bg-white text-slate-800 font-black rounded-full w-8 h-8 flex items-center justify-center shadow-lg border-2 border-slate-100 z-10 text-sm">
                  {student.points}
                </div>
                <div className="w-16 h-16 sm:w-20 sm:h-20 mb-2 flex items-center justify-center">
                  {stageInfo.stage === 0 ? (
                    <div className="w-12 h-12 sm:w-16 sm:h-16"><EggSVG /></div>
                  ) : (
                    <img src={spriteUrl} alt="Pokemon" className="w-full h-full object-contain drop-shadow-md group-hover:animate-bounce" />
                  )}
                </div>
                <div className="bg-black/40 backdrop-blur-sm w-full rounded-lg text-white font-bold text-xs sm:text-sm truncate px-1 py-1 text-center shadow-inner">
                  {student.name}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>

    {selectedStudent && (
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onClick={() => setSelectedStudentId(null)}>
        <div className="relative w-full max-w-sm bg-white rounded-3xl overflow-hidden shadow-2xl border-4 border-white animate-in zoom-in duration-200" onClick={e => e.stopPropagation()}>
          <button onClick={() => setSelectedStudentId(null)} className="absolute top-3 right-3 z-20 p-2 bg-white/80 hover:bg-slate-200 rounded-full text-slate-600 transition-colors shadow-sm">
            <X className="w-5 h-5" />
          </button>

          {(() => {
            const stageInfo = getStageInfo(selectedStudent.points);
            const theme = POKEMON_LINES[selectedStudent.line];
            const progressPercentage = calculateProgress(selectedStudent.points, stageInfo);
            const spriteUrl = getSpriteUrl(selectedStudent.line, stageInfo.stage);

            return (
              <div className="flex flex-col h-full">
                <div className={`p-4 text-center font-bold text-xl text-white shadow-md ${theme.theme}`}>
                  {selectedStudent.name}
                </div>
                <div className="flex-1 flex items-center justify-center p-8 bg-slate-50/50 min-h-[200px]">
                  {stageInfo.stage === 0 ? (
                    <div className="w-32 h-32"><EggSVG /></div>
                  ) : (
                    <img src={spriteUrl} alt="Pokemon" className="w-40 h-40 object-contain drop-shadow-xl animate-[bounce_3s_ease-in-out_infinite]" />
                  )}
                </div>
                <div className="p-6 bg-white flex flex-col gap-5 rounded-t-3xl shadow-[0_-10px_20px_rgba(0,0,0,0.05)]">
                  <div className="flex justify-between items-end">
                    <div>
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">Current Stage</span>
                      <span className="font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-full text-sm flex items-center gap-1">
                        {stageInfo.stage === 3 && <Star className="w-3 h-3 text-yellow-500 fill-yellow-500" />}
                        {stageInfo.name}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-4xl font-extrabold text-slate-800">{selectedStudent.points}</span>
                      <span className="text-sm font-semibold text-slate-500 ml-1">pts</span>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-slate-500 mb-1">
                      <span>{stageInfo.stage === 3 ? 'Max Level!' : 'Next Evolution'}</span>
                      {stageInfo.stage < 3 && <span>{selectedStudent.points} / {stageInfo.max + 1}</span>}
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden shadow-inner">
                      <div className={`h-3 rounded-full ${theme.bar} transition-all duration-500 ease-out`} style={{ width: `${progressPercentage}%` }}></div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 mt-1">
                    <button onClick={() => updatePoints(selectedStudent.id, -1)} className="flex items-center justify-center gap-1 py-3 px-4 rounded-xl font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"><Minus className="w-5 h-5" /> 1</button>
                    <button onClick={() => updatePoints(selectedStudent.id, 1)} className={`flex items-center justify-center gap-1 py-3 px-4 rounded-xl font-bold text-white transition-colors shadow-sm hover:shadow-md ${theme.theme}`}><Plus className="w-5 h-5" /> 1</button>
                  </div>
                  <div className="mt-1 pt-4 border-t border-slate-100">
                    {studentMessages[selectedStudent.id] ? (
                      <div className="relative bg-indigo-50 text-indigo-800 p-4 rounded-xl text-sm italic font-medium shadow-inner">
                        <button onClick={() => setStudentMessages(prev => { const newMsgs = {...prev}; delete newMsgs[selectedStudent.id]; return newMsgs; })} className="absolute -top-2 -right-2 bg-white rounded-full p-1.5 shadow-md text-slate-400 hover:text-red-500 transition-colors"><Trash2 className="w-3 h-3" /></button>
                        "{studentMessages[selectedStudent.id]}"
                      </div>
                    ) : (
                      <button onClick={() => handleGeneratePraise(selectedStudent)} disabled={generatingMessageId === selectedStudent.id} className="w-full flex items-center justify-center gap-2 py-3 px-3 rounded-xl text-sm font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 transition-colors disabled:opacity-50">
                        {generatingMessageId === selectedStudent.id ? <><Loader2 className="w-4 h-4 animate-spin" /> Thinking...</> : <><MessageSquare className="w-4 h-4" /> ✨ Professor Oak's Praise</>}
                      </button>
                    )}
                  </div>
                  <button onClick={() => { removeStudent(selectedStudent.id); setSelectedStudentId(null); }} className="w-full mt-2 text-xs font-semibold text-slate-400 hover:text-red-500 transition-colors flex items-center justify-center gap-1"><Trash2 className="w-3 h-3" /> Remove Student</button>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    )}
    
    {evolvingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/95 backdrop-blur-md overflow-hidden animate-in fade-in duration-300">
          <div className="absolute w-[600px] h-[600px] bg-yellow-400 rounded-full blur-[120px] opacity-20 animate-pulse"></div>
          <div className="relative z-10 flex flex-col items-center max-w-2xl p-8 text-center animate-in zoom-in duration-500">
            <div className="flex gap-4 mb-6 text-yellow-300">
              <Sparkles className="w-10 h-10 animate-bounce" />
              <Sparkles className="w-14 h-14 animate-bounce" />
              <Sparkles className="w-10 h-10 animate-bounce" />
            </div>
            <h2 className="text-5xl md:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-b from-yellow-200 to-yellow-500 mb-8 drop-shadow-[0_5px_15px_rgba(250,204,21,0.4)]">Congratulations,<br/>{evolvingStudent.name}!</h2>
            <div className="relative w-64 h-64 md:w-80 md:h-80 mb-8">
              <div className="absolute inset-0 bg-white rounded-full blur-2xl opacity-20"></div>
              <img src={getSpriteUrl(evolvingStudent.line, evolvingStudent.stageInfo.stage)} alt="Evolved Pokemon" className="relative z-10 w-full h-full object-contain drop-shadow-[0_20px_50px_rgba(255,255,255,0.3)] animate-[bounce_2s_ease-in-out_infinite]" />
            </div>
            <p className="text-2xl md:text-3xl text-white font-bold mb-10">Your companion has evolved to <br/><span className="text-yellow-400 text-4xl mt-2 block tracking-wider uppercase">{evolvingStudent.stageInfo.name}</span></p>
            <button onClick={() => setEvolvingStudent(null)} className="px-10 py-4 bg-yellow-400 hover:bg-yellow-300 text-yellow-900 font-extrabold rounded-full text-2xl transition-all hover:scale-110 shadow-[0_0_30px_rgba(250,204,21,0.5)]">Awesome!</button>
          </div>
        </div>
      )}
    </div>
  );
}
