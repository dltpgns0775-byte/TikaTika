const socket = io();

let myTeam = '';
const gameArea = document.getElementById('game-area');
let prevBoard = { green: [[], [], []], red: [[], [], []] }; 

let isMuted = false; 

function playHitSound() {
  if (isMuted) return; 

  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  const audioCtx = new AudioContext();

  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  
  osc.type = 'sine';
  osc.frequency.setValueAtTime(1100, audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(800, audioCtx.currentTime + 0.04);
  
  gainNode.gain.setValueAtTime(0.8, audioCtx.currentTime);
  gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.05);
  
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  
  osc.start();
  osc.stop(audioCtx.currentTime + 0.06);

  const bufferSize = audioCtx.sampleRate * 0.01; 
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  const noise = audioCtx.createBufferSource();
  noise.buffer = buffer;

  const filter = audioCtx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(3500, audioCtx.currentTime);

  const noiseGain = audioCtx.createGain();
  noiseGain.gain.setValueAtTime(0.4, audioCtx.currentTime);
  noiseGain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.015); 

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(audioCtx.destination);

  noise.start();
  noise.stop(audioCtx.currentTime + 0.02);
}

function adjustBoardScale() {
  const gameArea = document.getElementById('game-area');
  if (!gameArea || gameArea.style.display === 'none') return;

  const screenWidth = window.innerWidth;
  
  if (screenWidth < 700) {
    const baseWidth = 660; 
    const scale = (screenWidth - 20) / baseWidth; 
    
    gameArea.style.transformOrigin = 'top left';
    gameArea.style.transform = `scale(${scale})`;
    
    const scaledWidth = baseWidth * scale;
    const leftMargin = (screenWidth - scaledWidth) / 2;
    gameArea.style.marginLeft = `${leftMargin}px`;
    
    const originalHeight = gameArea.scrollHeight;
    const scaledHeight = originalHeight * scale;
    gameArea.style.marginBottom = `-${originalHeight - scaledHeight}px`;
  } else {
    gameArea.style.transform = '';
    gameArea.style.transformOrigin = '';
    gameArea.style.marginBottom = '';
    gameArea.style.marginLeft = 'auto'; 
    gameArea.style.marginRight = 'auto';
  }
}

window.addEventListener('resize', adjustBoardScale);

const muteBtn = document.getElementById('mute-btn');
muteBtn.addEventListener('click', () => {
  isMuted = !isMuted;
  if (isMuted) {
    muteBtn.innerText = '🔇 음소거';
    muteBtn.style.backgroundColor = '#a4b0be';
  } else {
    muteBtn.innerText = '🔊 소리 켜짐';
    muteBtn.style.backgroundColor = '#ff9f43';
  }
});

document.getElementById('rule-btn').addEventListener('click', () => { document.getElementById('rule-modal').style.display = 'flex'; });
document.getElementById('close-rule-btn').addEventListener('click', () => { document.getElementById('rule-modal').style.display = 'none'; });
document.getElementById('open-ai-btn').addEventListener('click', () => { document.getElementById('ai-modal').style.display = 'flex'; });
document.getElementById('close-ai-btn').addEventListener('click', () => { document.getElementById('ai-modal').style.display = 'none'; });

document.getElementById('ai-easy-btn').addEventListener('click', () => {
  socket.emit('startAIGame', 'easy');
  document.getElementById('ai-modal').style.display = 'none';
});
document.getElementById('ai-hard-btn').addEventListener('click', () => {
  socket.emit('startAIGame', 'hard');
  document.getElementById('ai-modal').style.display = 'none';
});

document.getElementById('set-nick-btn').addEventListener('click', () => {
  const nick = document.getElementById('nickname-input').value.trim();
  if (nick) {
    socket.emit('setNickname', nick);
    document.getElementById('nickname-section').style.display = 'none';
    document.getElementById('lobby-section').style.display = 'block';
  }
});

document.getElementById('create-room-btn').addEventListener('click', () => socket.emit('createRoom'));
socket.on('roomCreated', (roomId) => {
  document.getElementById('room-status').innerHTML = `방 번호: <strong style="color:red;">${roomId}</strong><br>대기 중...`;
});

document.getElementById('join-room-btn').addEventListener('click', () => {
  const roomId = document.getElementById('room-id-input').value.trim();
  if (roomId) socket.emit('joinRoom', roomId);
});

socket.on('errorMsg', alert);

socket.on('gameStart', (data) => {
  myTeam = data.team;
  document.getElementById('lobby-section').style.display = 'none';
  gameArea.style.display = 'block';
  
  const teamKor = myTeam === 'green' ? '🟢 초록' : '🔴 빨강';
  document.getElementById('my-team').innerText = `내 진영: [${teamKor}] VS ${data.opponent}`;
  
  setTimeout(adjustBoardScale, 50);
});

const rerollBtn = document.getElementById('reroll-btn');
rerollBtn.addEventListener('click', () => { socket.emit('rerollDice'); });

function calcLineScore(line) {
  let counts = {};
  line.forEach(d => counts[d.val] = (counts[d.val] || 0) + 1);
  let score = 0;
  for (let v in counts) score += (2 * counts[v] - 1) * parseInt(v);
  return score;
}

function renderBoard(side, boardData) {
  let totalScore = 0;
  boardData.forEach((line, i) => {
    const rowEl = document.querySelector(`.row[data-side="${side}"][data-line="${i}"] .slots`);
    const scoreEl = document.getElementById(`${side}-line-${i}`);
    
    rowEl.innerHTML = '';
    line.forEach((d, idx) => {
      const isNew = !prevBoard[side][i] || prevBoard[side][i].length <= idx;
      
      // ★ 수정됨: 데이터에 기록된 주사위 주인(owner)의 색상을 적용. 없으면 기본 진영색 적용.
      const ownerClass = d.owner ? `${d.owner}-die` : `${side}-die`;
      const invClass = d.inv ? 'invincible-golden' : '';

      const die = document.createElement('div');
      die.className = `die ${ownerClass} ${invClass} ${isNew ? 'new-die' : ''}`;
      die.innerText = d.val;
      rowEl.appendChild(die);
    });

    const lineScore = calcLineScore(line);
    scoreEl.innerText = lineScore;
    totalScore += lineScore;
  });
  document.getElementById(`${side}-total-score`).innerText = `(${totalScore}점)`;
}

function applyBoardUpdate(game) {
  if (game.shake) {
    document.body.classList.remove('shake-screen');
    void document.body.offsetWidth;
    document.body.classList.add('shake-screen');
  }

  document.getElementById('current-dice').innerText = game.currentDice.val;
  document.getElementById('inv-badge').style.display = game.currentDice.inv ? 'inline' : 'none';

  renderBoard('green', game.board.green);
  renderBoard('red', game.board.red);

  prevBoard = JSON.parse(JSON.stringify(game.board));

  const turnInd = document.getElementById('turn-indicator');
  
  if (game.turn === myTeam) {
    if (!game.rerollUsed[myTeam]) {
      rerollBtn.disabled = false;
      rerollBtn.innerText = '🔄 주사위 다시 굴리기 (남은 횟수: 1번)';
    } else {
      rerollBtn.disabled = true;
      rerollBtn.innerText = '❌ 다시 굴리기 사용 완료';
    }

    if (game.state === 'BONUS') {
      turnInd.innerText = '⭐ 보너스 무적 턴! (아군/적군 빈칸 자유 배치)';
      turnInd.style.color = '#eab308';
    } else {
      turnInd.innerText = '내 턴입니다! 내 진영의 줄을 클릭하세요.';
      turnInd.style.color = '#3b82f6';
    }
  } else {
    turnInd.innerText = '상대방 턴 대기 중...';
    turnInd.style.color = '#888';
    rerollBtn.disabled = true;
    rerollBtn.innerText = game.rerollUsed[myTeam] ? '❌ 다시 굴리기 사용 완료' : '상대 턴 대기 중...';
  }

  adjustBoardScale();
}

socket.on('updateBoard', (game) => {
  if (game.shake && game.destroyedLine !== null && game.destroyedVal !== null && game.strikerTeam) {
    const line = game.destroyedLine;
    const val = game.destroyedVal;
    const striker = game.strikerTeam;
    const target = striker === 'green' ? 'red' : 'green';

    const strikerRow = document.querySelector(`.row[data-side="${striker}"][data-line="${line}"]`);
    const targetRow = document.querySelector(`.row[data-side="${target}"][data-line="${line}"] .slots`);

    const fakeDie = document.createElement('div');
    fakeDie.className = `die ${striker}-die strike-dash-${striker}`;
    fakeDie.innerText = val;
    fakeDie.style.position = 'absolute';
    fakeDie.style.zIndex = '999';
    
    if (striker === 'green') {
       fakeDie.style.right = '20px';
    } else {
       fakeDie.style.left = '20px';
    }
    
    strikerRow.style.position = 'relative';
    strikerRow.appendChild(fakeDie);

    setTimeout(() => {
        document.body.classList.remove('shake-screen');
        void document.body.offsetWidth;
        document.body.classList.add('shake-screen');

        playHitSound();

        // ★ 모바일 진동(햅틱 피드백) 코드 추가!
        if (navigator.vibrate) {
          // 60ms 진동 -> 40ms 쉬고 -> 100ms 강한 진동 (타격감 패턴)
          navigator.vibrate([60, 40, 100]); 
        }

        [...targetRow.children].forEach(die => {
          if (parseInt(die.innerText) === val && !die.classList.contains('invincible-golden') && !die.classList.contains('invincible')) {
            die.classList.add('fly-away');
          }
        });
    }, 240);

    setTimeout(() => {
        if (fakeDie.parentNode) fakeDie.remove();
        game.shake = false; 
        applyBoardUpdate(game);
    }, 600);

  } else {
    applyBoardUpdate(game);
  }
});

socket.on('diceRerolled', (data) => {
  if (data.team !== myTeam) {
    const toast = document.getElementById('toast-msg');
    toast.innerText = '🔄 상대방이 주사위를 다시 굴렸습니다!';
    toast.style.display = 'block';
    
    setTimeout(() => {
      toast.style.display = 'none';
    }, 2000);
  }
});

document.querySelectorAll('.row').forEach(row => {
  row.addEventListener('click', () => {
    const targetSide = row.getAttribute('data-side');
    const lineIndex = row.getAttribute('data-line');
    socket.emit('makeMove', { targetSide, lineIndex });
  });
});

socket.on('gameOver', (data) => {
  renderBoard('green', data.game.board.green);
  renderBoard('red', data.game.board.red);
  
  let resultMsg = '';
  if (data.winner === myTeam) resultMsg = '🎉 게임 승리!';
  else if (data.winner === 'draw') resultMsg = '🤝 무승부!';
  else resultMsg = '😥 게임 패배...';

  const myLineWins = myTeam === 'green' ? data.lineWins.green : data.lineWins.red;
  const oppLineWins = myTeam === 'green' ? data.lineWins.red : data.lineWins.green;

  setTimeout(() => {
    alert(`${resultMsg}\n\n[결과 요약]\n내 라인 승리: ${myLineWins} / 적 라인 승리: ${oppLineWins}\n내 총점: ${data.scores[myTeam]} / 적 총점: ${data.scores[myTeam === 'green' ? 'red' : 'green']}`);
    window.location.reload();
  }, 500);
});

socket.on('playerLeft', () => {
  alert('상대방이 게임을 나갔습니다.');
  window.location.reload();
});