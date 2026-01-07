/**
 * 🎹 AUDIO ENGINE (Web Audio API)
 */
const AudioContext = window.AudioContext || window.webkitAudioContext;
let audioCtx;
let osc, gainNode, filterNode, analyser;
let isAudioInit = false;
let isPlaying = false;

// Visualizer Data
let dataArray;
let bufferLength;

function initAudio() {
    if (isAudioInit) return;
    
    document.getElementById('start-btn').style.display = 'none';
    
    audioCtx = new AudioContext();

    // 1. Oscillator (Source)
    osc = audioCtx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 440;

    // 2. Filter (Tone Color)
    filterNode = audioCtx.createBiquadFilter();
    filterNode.type = 'lowpass';
    filterNode.frequency.value = 1000;
    filterNode.Q.value = 5; // Resonance

    // 3. Gain (Volume)
    gainNode = audioCtx.createGain();
    gainNode.gain.value = 0; // Start silent

    // 4. Analyser (Visuals)
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    bufferLength = analyser.frequencyBinCount;
    dataArray = new Uint8Array(bufferLength);

    // 5. Delay Effect (Space Echo)
    const delayNode = audioCtx.createDelay();
    delayNode.delayTime.value = 0.3;
    const delayGain = audioCtx.createGain();
    delayGain.gain.value = 0.4;
    
    // Connect Graph
    // OSC -> FILTER -> GAIN -> ANALYSER -> OUT
    osc.connect(filterNode);
    filterNode.connect(gainNode);
    gainNode.connect(analyser);
    analyser.connect(audioCtx.destination);

    // Connect Delay Loop
    // GAIN -> DELAY -> DELAY_GAIN -> GAIN (Feedback loop)
    gainNode.connect(delayNode);
    delayNode.connect(delayGain);
    delayGain.connect(audioCtx.destination); // Send echo to out
    delayGain.connect(delayNode); // Feedback

    osc.start();
    isAudioInit = true;
}

/**
 * 🎨 VISUAL ENGINE
 */
const canvas = document.querySelector('.output_canvas');
const ctx = canvas.getContext('2d');
const freqDisplay = document.getElementById('freq-display');
const videoElement = document.querySelector('.input_video');

let width, height;

function updateSynthesizer(x, y, fingers) {
    if (!isAudioInit) return;

    // Smooth ramp to avoid clicking
    const now = audioCtx.currentTime;

    // 1. Frequency (Pitch) - X Axis
    // Map 0.0-1.0 to 100Hz - 1000Hz 
    const minFreq = 100;
    const maxFreq = 1000;
    const frequency = minFreq + (x * (maxFreq - minFreq));
    
    osc.frequency.setTargetAtTime(frequency, now, 0.05); // Glide

    // 2. Filter (Brightness) - Y Axis (Inverted: Top = Bright, Bottom = Muffled)
    // Map 0.0-1.0 to 200Hz - 5000Hz
    // Note: Hand Y is 0 at top. So (1-y) puts high cutoff at top.
    const minFilter = 200;
    const maxFilter = 6000;
    const filterVal = minFilter + ((1 - y) * (maxFilter - minFilter));
    filterNode.frequency.setTargetAtTime(filterVal, now, 0.05);

    // 3. Waveform Select
    let type = 'sine';
    let label = 'SINE (SMOOTH)';
    let color = '#00ffff';

    if (fingers >= 3) { type = 'square'; label = 'SQUARE (RETRO)'; color = '#ff00ff'; }
    else if (fingers === 2) { type = 'sawtooth'; label = 'SAW (BUZZY)'; color = '#ffff00'; }
    else { type = 'sine'; label = 'SINE (SMOOTH)'; color = '#00ffff'; }

    if (osc.type !== type) osc.type = type;

    // Update UI
    freqDisplay.innerText = `${Math.round(frequency)}Hz | ${label}`;
    freqDisplay.style.borderColor = color;
    freqDisplay.style.color = color;
    freqDisplay.style.boxShadow = `0 0 15px ${color}`;

    // Volume On
    gainNode.gain.setTargetAtTime(0.3, now, 0.05);
    isPlaying = true;

    return color;
}

function stopSound() {
    if (isAudioInit && isPlaying) {
        gainNode.gain.setTargetAtTime(0, audioCtx.currentTime, 0.1);
        isPlaying = false;
        freqDisplay.innerText = "SILENCE";
        freqDisplay.style.borderColor = "#555";
        freqDisplay.style.color = "#aaa";
        freqDisplay.style.boxShadow = "none";
    }
}

function countFingers(landmarks) {
    const tips = [8, 12, 16, 20]; // Index, Middle, Ring, Pinky
    const pips = [6, 10, 14, 18];
    let count = 0;
    
    // Check wrist distance vs tip distance
    const wrist = landmarks[0];
    
    // Calculate Euclidean distance for robustness
    const dist = (p1, p2) => Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));

    tips.forEach((tipIdx, i) => {
        if (dist(landmarks[tipIdx], wrist) > dist(landmarks[pips[i]], wrist)) {
            count++;
        }
    });
    return count;
}

/**
 * 🖥️ RENDER LOOP
 */
function onResults(results) {
    // Resize logic
    width = videoElement.videoWidth;
    height = videoElement.videoHeight;
    canvas.width = width;
    canvas.height = height;

    ctx.clearRect(0, 0, width, height);
    
    // Draw Retro Grid lines at bottom
    drawRetroGrid(ctx, width, height);

    let activeColor = '#00ffff';

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        const landmarks = results.multiHandLandmarks[0];
        const fingers = countFingers(landmarks);
        
        // Get Index Finger Position (Normalized)
        const indexTip = landmarks[8];
        // Mirror X
        const x = 1 - indexTip.x;
        const y = indexTip.y;
        
        // Audio Logic
        activeColor = updateSynthesizer(x, y, fingers);

        // --- VISUALIZER ---
        if (isAudioInit) {
            analyser.getByteTimeDomainData(dataArray);

            const screenX = x * width;
            const screenY = y * height;

            ctx.lineWidth = 4;
            ctx.strokeStyle = activeColor;
            ctx.beginPath();

            const sliceWidth = width * 1.0 / bufferLength;
            let vX = 0;

            ctx.moveTo(0, screenY); // Start left edge at finger height

            for (let i = 0; i < bufferLength; i++) {
                const v = dataArray[i] / 128.0; // 0.0 to 2.0 (1.0 is center)
                const yOffset = (v - 1) * 200; // Scale amplitude
                
                const waveY = screenY + yOffset;
                
                ctx.lineTo(vX, waveY);
                vX += sliceWidth;
            }

            ctx.lineTo(width, screenY);
            
            // Glow effect
            ctx.shadowBlur = 20;
            ctx.shadowColor = activeColor;
            ctx.stroke();
            ctx.shadowBlur = 0;

            // Draw Finger Point
            ctx.beginPath();
            ctx.arc(screenX, screenY, 15, 0, Math.PI * 2);
            ctx.fillStyle = activeColor;
            ctx.fill();
            
            // Connection line from finger to bottom (Pitch indicator)
            ctx.beginPath();
            ctx.moveTo(screenX, screenY);
            ctx.lineTo(screenX, height);
            ctx.strokeStyle = `rgba(255, 255, 255, 0.2)`;
            ctx.lineWidth = 1;
            ctx.setLineDash([5, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
        }

    } else {
        stopSound();
        // Draw idle visual (flat line)
        ctx.beginPath();
        ctx.moveTo(0, height/2);
        ctx.lineTo(width, height/2);
        ctx.strokeStyle = '#333';
        ctx.stroke();
    }
}

function drawRetroGrid(ctx, w, h) {
    const horizon = h * 0.7;
    ctx.strokeStyle = 'rgba(255, 0, 255, 0.3)';
    ctx.lineWidth = 2;
    
    // Vertical Perspective Lines
    const centerX = w / 2;
    for (let i = -10; i <= 10; i++) {
        ctx.beginPath();
        ctx.moveTo(centerX + (i * 50), horizon); // Horizon points closer
        ctx.lineTo(centerX + (i * 200), h); // Bottom points spread out
        ctx.stroke();
    }

    // Horizontal Moving Lines (Fake animation)
    const time = Date.now() / 500;
    const offset = (time % 1) * 40;
    
    for (let i = 0; i < 10; i++) {
        const y = horizon + (i * 40) + offset;
        if (y > h) continue;
        
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }
}

/**
 * ⚙️ SETUP
 */
const hands = new Hands({locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`});
hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
});
hands.onResults(onResults);

const camera = new Camera(videoElement, {
    onFrame: async () => await hands.send({image: videoElement}),
    width: 1280,
    height: 720
});

camera.start();