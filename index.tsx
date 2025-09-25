/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import {GoogleGenAI} from '@google/genai';

// --- DOM Element Selection ---
const apiKey = process.env.API_KEY;
const ai = new GoogleGenAI({apiKey});

const promptInput = document.getElementById('prompt-input') as HTMLTextAreaElement;
const imagePromptInput = document.getElementById('image-prompt-input') as HTMLTextAreaElement;
const urlInput = document.getElementById('url-input') as HTMLInputElement;
const urlPromptInput = document.getElementById('url-prompt-input') as HTMLTextAreaElement;
const imageInput = document.getElementById('image-input') as HTMLInputElement;
const imagePreview = document.getElementById('image-preview') as HTMLImageElement;
const submitButton = document.getElementById('submit-button') as HTMLButtonElement;
const responseContainer = document.getElementById('response-container') as HTMLDivElement;
const groundingContainer = document.getElementById('grounding-container') as HTMLDivElement;
const loader = document.getElementById('loader') as HTMLDivElement;

const textTab = document.getElementById('text-tab') as HTMLButtonElement;
const imageTab = document.getElementById('image-tab') as HTMLButtonElement;
const urlTab = document.getElementById('url-tab') as HTMLButtonElement;
const historyTab = document.getElementById('history-tab') as HTMLButtonElement;
const textPanel = document.getElementById('text-panel') as HTMLDivElement;
const imagePanel = document.getElementById('image-panel') as HTMLDivElement;
const urlPanel = document.getElementById('url-panel') as HTMLDivElement;
const historyPanel = document.getElementById('history-panel') as HTMLDivElement;
const historyList = document.getElementById('history-list') as HTMLDivElement;
const clearHistoryButton = document.getElementById('clear-history-button') as HTMLButtonElement;

// Microphone buttons
const micButtons = {
    text: document.getElementById('mic-prompt-input') as HTMLButtonElement,
    image: document.getElementById('mic-image-prompt-input') as HTMLButtonElement,
    url: document.getElementById('mic-url-prompt-input') as HTMLButtonElement,
};

let activeTab: 'text' | 'image' | 'url' | 'history' = 'text';

// --- Type Definitions ---
interface HistoryItem {
  id: number;
  type: 'text' | 'image' | 'url';
  prompt: {
    text?: string;
    imageUrl?: string;
    url?: string;
  };
  response: string;
  timestamp: string;
}

// --- Utility Functions ---
if (!apiKey) {
  responseContainer.textContent = 'API_KEY environment variable not set. Please configure it in your environment.';
  throw new Error("API_KEY environment variable not set");
}

/**
 * Converts a File object to a base64 string.
 */
const fileToGenerativePart = async (file: File) => {
  const base64EncodedDataPromise = new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
    reader.readAsDataURL(file);
  });
  return {
    inlineData: { data: await base64EncodedDataPromise, mimeType: file.type },
  };
};

/**
 * Converts a File object to a data URL string.
 */
const fileToDataURL = (file: File): Promise<string> => {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsDataURL(file);
    });
};

// --- History Management ---
const getHistory = (): HistoryItem[] => {
    const historyJson = localStorage.getItem('gemini-history');
    return historyJson ? JSON.parse(historyJson) : [];
};

const saveHistory = (history: HistoryItem[]) => {
    localStorage.setItem('gemini-history', JSON.stringify(history));
};

const addToHistory = (item: Omit<HistoryItem, 'id' | 'timestamp'>) => {
    const history = getHistory();
    const newHistoryItem: HistoryItem = {
        ...item,
        id: Date.now(),
        timestamp: new Date().toISOString(),
    };
    history.unshift(newHistoryItem); // Add to the beginning
    saveHistory(history);
};

const renderHistory = () => {
    const history = getHistory();
    historyList.innerHTML = '';
    if (history.length === 0) {
        historyList.innerHTML = '<p>No history yet. Submit a prompt to get started!</p>';
        clearHistoryButton.classList.add('hidden');
        return;
    }

    clearHistoryButton.classList.remove('hidden');
    history.forEach(item => {
        const itemElement = document.createElement('div');
        itemElement.className = 'history-item';

        const meta = document.createElement('div');
        meta.className = 'history-item-meta';
        meta.textContent = `${item.type.toUpperCase()} - ${new Date(item.timestamp).toLocaleString()}`;
        itemElement.appendChild(meta);

        const promptElement = document.createElement('div');
        promptElement.className = 'history-item-prompt';
        let promptHTML = '';
        if (item.prompt.imageUrl) {
            promptHTML += `<img src="${item.prompt.imageUrl}" alt="Prompt image" class="history-image">`;
        }
        if (item.prompt.url) {
            promptHTML += `<h4>URL:</h4><p>${item.prompt.url}</p>`;
        }
        if (item.prompt.text) {
            promptHTML += `<h4>Prompt:</h4><p>${item.prompt.text}</p>`;
        }
        promptElement.innerHTML = promptHTML;
        itemElement.appendChild(promptElement);


        const responseElement = document.createElement('div');
        responseElement.className = 'history-item-response';
        responseElement.innerHTML = `<h4>Response:</h4><p>${item.response}</p>`;
        itemElement.appendChild(responseElement);

        historyList.appendChild(itemElement);
    });
}

const handleClearHistory = () => {
    if (confirm('Are you sure you want to clear your entire history? This cannot be undone.')) {
        saveHistory([]);
        renderHistory();
    }
}


// --- UI State Management ---
const setLoading = (isLoading: boolean) => {
  loader.classList.toggle('hidden', !isLoading);
  submitButton.disabled = isLoading;
  promptInput.disabled = isLoading;
  imagePromptInput.disabled = isLoading;
  urlInput.disabled = isLoading;
  urlPromptInput.disabled = isLoading;
  imageInput.disabled = isLoading;
};

const clearOutput = () => {
    responseContainer.textContent = '';
    groundingContainer.innerHTML = '';
}

const displayError = (error: unknown) => {
    console.error(error);
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred.';
    responseContainer.textContent = `Error: ${errorMessage}`;
}

const displayGrounding = (chunks: any[]) => {
    if (!chunks || chunks.length === 0) return;

    const heading = document.createElement('h3');
    heading.textContent = 'Sources';
    groundingContainer.appendChild(heading);

    chunks.forEach(chunk => {
        if (chunk.web && chunk.web.uri) {
            const link = document.createElement('a');
            link.href = chunk.web.uri;
            link.textContent = chunk.web.title || chunk.web.uri;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            groundingContainer.appendChild(link);
        }
    });
}

// --- API Call Handlers ---
const handleTextPrompt = async () => {
  const prompt = promptInput.value.trim();
  if (!prompt) {
    responseContainer.textContent = 'Please enter a prompt.';
    return;
  }

  const responseStream = await ai.models.generateContentStream({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  let fullResponse = '';
  for await (const chunk of responseStream) {
    fullResponse += chunk.text;
    responseContainer.textContent = fullResponse;
  }
  addToHistory({ type: 'text', prompt: { text: prompt }, response: fullResponse });
};

const handleImagePrompt = async () => {
    const file = imageInput.files?.[0];
    if (!file) {
        responseContainer.textContent = 'Please select an image file.';
        return;
    }

    const prompt = imagePromptInput.value.trim();
    const [imagePart, imageDataUrl] = await Promise.all([fileToGenerativePart(file), fileToDataURL(file)]);

    const contents: ({ inlineData: { data: string; mimeType: string; }; } | { text: string; })[] = [imagePart];
    if (prompt) {
        contents.push({text: prompt});
    }

    const responseStream = await ai.models.generateContentStream({
        model: 'gemini-2.5-flash',
        contents: { parts: contents },
    });

    let fullResponse = '';
    for await (const chunk of responseStream) {
        fullResponse += chunk.text;
        responseContainer.textContent = fullResponse;
    }
    addToHistory({ type: 'image', prompt: { text: prompt, imageUrl: imageDataUrl }, response: fullResponse });
};

const handleUrlPrompt = async () => {
    const url = urlInput.value.trim();
    const prompt = urlPromptInput.value.trim();
    if (!url || !prompt) {
        responseContainer.textContent = 'Please enter both a URL and a prompt.';
        return;
    }

    const fullPrompt = `URL: "${url}", Instructions: "${prompt}"`;
    const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: fullPrompt,
        config: {
            tools: [{googleSearch: {}}],
        },
    });

    responseContainer.textContent = response.text;
    displayGrounding(response.candidates?.[0]?.groundingMetadata?.groundingChunks);
    addToHistory({ type: 'url', prompt: { url: url, text: prompt }, response: response.text });
}


// --- Main Event Handler ---
const handleSubmit = async () => {
  setLoading(true);
  clearOutput();

  try {
    switch (activeTab) {
      case 'text':
        await handleTextPrompt();
        break;
      case 'image':
        await handleImagePrompt();
        break;
      case 'url':
        await handleUrlPrompt();
        break;
    }
  } catch (error) {
    displayError(error);
  } finally {
    setLoading(false);
  }
};


// --- Event Listeners ---
submitButton.addEventListener('click', handleSubmit);

const switchTab = (tab: 'text' | 'image' | 'url' | 'history') => {
    activeTab = tab;
    // Update button styles
    textTab.classList.toggle('active', tab === 'text');
    imageTab.classList.toggle('active', tab === 'image');
    urlTab.classList.toggle('active', tab === 'url');
    historyTab.classList.toggle('active', tab === 'history');
    textTab.setAttribute('aria-selected', (tab === 'text').toString());
    imageTab.setAttribute('aria-selected', (tab === 'image').toString());
    urlTab.setAttribute('aria-selected', (tab === 'url').toString());
    historyTab.setAttribute('aria-selected', (tab === 'history').toString());


    // Update panel visibility
    textPanel.hidden = tab !== 'text';
    imagePanel.hidden = tab !== 'image';
    urlPanel.hidden = tab !== 'url';
    historyPanel.hidden = tab !== 'history';

    // Toggle main UI elements
    const isHistoryTab = tab === 'history';
    submitButton.hidden = isHistoryTab;
    responseContainer.hidden = isHistoryTab;
    groundingContainer.hidden = isHistoryTab;
    loader.classList.add('hidden'); // Hide loader when switching tabs

    if (isHistoryTab) {
        renderHistory();
    } else {
        clearOutput();
    }
};

textTab.addEventListener('click', () => switchTab('text'));
imageTab.addEventListener('click', () => switchTab('image'));
urlTab.addEventListener('click', () => switchTab('url'));
historyTab.addEventListener('click', () => switchTab('history'));
clearHistoryButton.addEventListener('click', handleClearHistory);

imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    if (file) {
        imagePreview.src = URL.createObjectURL(file);
        imagePreview.classList.remove('hidden');
    } else {
        imagePreview.classList.add('hidden');
    }
});

// --- Voice-to-Text ---
const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
let recognition: any;

if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;

    let isListening = false;
    let currentMicButton: HTMLButtonElement | null = null;
    let targetTextarea: HTMLTextAreaElement | null = null;
    let finalTranscript = '';
    const allMicButtons = Object.values(micButtons);

    recognition.onstart = () => {
        isListening = true;
        currentMicButton?.classList.add('listening');
        currentMicButton?.setAttribute('aria-label', 'Stop voice input');
        // Re-enable the current button so it can be clicked to stop.
        if (currentMicButton) {
            currentMicButton.disabled = false;
        }
    };

    recognition.onend = () => {
        isListening = false;
        currentMicButton?.classList.remove('listening');
        currentMicButton?.setAttribute('aria-label', 'Start voice input');
        // Re-enable all buttons.
        allMicButtons.forEach(btn => btn.disabled = false);
        currentMicButton = null;
        targetTextarea = null;
    };

    recognition.onerror = (event: any) => {
        console.error('Speech recognition error:', event.error);
        if (event.error === 'not-allowed') {
            alert('Microphone access was denied. Please allow microphone access in your browser settings to use this feature.');
        }
        // onend is usually called after an error, which will handle cleanup.
    };

    recognition.onresult = (event: any) => {
        let interimTranscript = '';
        // Start from the last result index
        for (let i = event.resultIndex; i < event.results.length; ++i) {
            const transcript = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
                // Append final results to our master transcript
                finalTranscript += transcript;
            } else {
                // Show interim results
                interimTranscript += transcript;
            }
        }
        if (targetTextarea) {
            // Update the textarea with the combined final and interim transcripts
            targetTextarea.value = finalTranscript + interimTranscript;
        }
    };

    const handleMicClick = (button: HTMLButtonElement, textarea: HTMLTextAreaElement) => {
        if (isListening) {
            // If already listening, this click should stop it.
            recognition.stop();
        } else {
            // Not listening, so start.
            // Disable all mic buttons immediately to prevent race conditions.
            allMicButtons.forEach(btn => btn.disabled = true);
            
            targetTextarea = textarea;
            currentMicButton = button;
            try {
                // Initialize finalTranscript with existing text, adding a space if necessary.
                finalTranscript = textarea.value;
                if (finalTranscript.length > 0 && !finalTranscript.endsWith(' ')) {
                    finalTranscript += ' ';
                }
                recognition.start();
            } catch (e) {
                // This error is typically "recognition has already started".
                console.error("Error starting speech recognition:", e);
                // If it fails to start, re-enable all buttons.
                allMicButtons.forEach(btn => btn.disabled = false);
            }
        }
    };

    micButtons.text.addEventListener('click', () => handleMicClick(micButtons.text, promptInput));
    micButtons.image.addEventListener('click', () => handleMicClick(micButtons.image, imagePromptInput));
    micButtons.url.addEventListener('click', () => handleMicClick(micButtons.url, urlPromptInput));

} else {
    console.warn('Speech Recognition API not supported in this browser.');
    // Hide all mic buttons if the API is not supported
    Object.values(micButtons).forEach(button => button.classList.add('hidden'));
}


// --- Initial Setup ---
// On load, switch to the default tab
switchTab('text');

// --- Service Worker Registration ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then(registration => {
      console.log('ServiceWorker registration successful with scope: ', registration.scope);
    }, err => {
      console.log('ServiceWorker registration failed: ', err);
    });
  });
}