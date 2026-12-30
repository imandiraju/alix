// ─── Socket.IO Session Handlers ─────────────────────────────────────────────

import type { Server, Socket } from 'socket.io';
import mongoose from 'mongoose';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  CreateSessionPayload,
  JoinSessionPayload,
  StartGamePayload,
  NextQuestionPayload,
  SubmitAnswerPayload,
  EndGamePayload,
  Quiz as SharedQuiz,
} from '@alix/shared';
import { SessionStatus, QuestionType, DEFAULT_QUIZ_SETTINGS } from '@alix/shared';
import { GameSessionManager } from '../engine/GameSession.js';
import { calculateScore } from '../engine/ScoreCalculator.js';
import { Quiz } from '../models/Quiz.js';
import { GameSessionModel } from '../models/GameSession.js';
import { dispatchN8nEvent } from '../services/n8nBridge.js';

type IOServer = Server<ClientToServerEvents, ServerToClientEvents>;
type IOSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export const sessionManager = new GameSessionManager();
const activeTimers = new Map<string, NodeJS.Timeout>();

function resolveQuestionMeta(q: any) {
  const rawQType = String(q?.questionType || q?.type || 'multiple_choice').toLowerCase();
  const cIdx =
    typeof q?.correctIndex === 'number'
      ? q.correctIndex
      : Array.isArray(q?.correctIndices) && q.correctIndices.length > 0
      ? Number(q.correctIndices[0])
      : !isNaN(Number(q?.correctAnswer))
      ? Number(q.correctAnswer)
      : 0;

  const correctIndices: number[] =
    Array.isArray(q?.correctIndices) && q.correctIndices.length > 0
      ? Array.from(new Set(q.correctIndices.map(Number).filter((n: number) => !isNaN(n))))
      : typeof q?.correctAnswer === 'string' && q.correctAnswer.includes(',')
      ? Array.from(
          new Set(
            q.correctAnswer
              .split(',')
              .map((s: string) => Number(s.trim()))
              .filter((n: number) => !isNaN(n))
          )
        )
      : [cIdx];

  const isPoll = rawQType === 'poll';
  const isMulti =
    !isPoll &&
    (rawQType === 'multi_select' ||
      rawQType === 'multiple_select' ||
      Boolean(q?.allowMultiple) ||
      correctIndices.length > 1);
  const isTrueFalse = !isPoll && !isMulti && rawQType === 'true_false';

  const type = isPoll
    ? QuestionType.POLL
    : isTrueFalse
    ? QuestionType.TRUE_FALSE
    : isMulti
    ? QuestionType.MULTI_SELECT
    : QuestionType.MULTIPLE_CHOICE;

  const questionType = isPoll
    ? 'poll'
    : isTrueFalse
    ? 'true_false'
    : isMulti
    ? 'multi_select'
    : 'multiple_choice';

  return {
    type,
    questionType,
    isMulti,
    isPoll,
    isTrueFalse,
    correctIndex: correctIndices[0] ?? cIdx,
    correctIndices,
    correctAnswer: isMulti
      ? correctIndices.map(String).sort().join(',')
      : isPoll
      ? 'poll'
      : String(correctIndices[0] ?? cIdx),
  };
}

function adaptQuestionsToSharedQuiz(rawQuestions: any[]): any[] {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return [];
  return rawQuestions.map((q: any, idx: number) => {
    const rawOpts: any[] = Array.isArray(q.options) ? q.options : [];
    // Filter out trailing blank options (e.g. True/False questions where options 3 & 4 are "")
    const nonBlankOpts = rawOpts.filter((opt: any) => {
      const txt = typeof opt === 'string' ? opt : opt?.text;
      return txt !== undefined && String(txt).trim().length > 0;
    });
    const finalOpts = nonBlankOpts.length >= 2 ? nonBlankOpts : rawOpts;
    const meta = resolveQuestionMeta(q);

    return {
      id: q.id || `q-${idx + 1}`,
      text: q.text || `Question ${idx + 1}`,
      type: meta.type,
      questionType: meta.questionType,
      allowMultiple: meta.isMulti,
      image: q.image || q.mediaUrl || '',
      mediaUrl: q.mediaUrl || q.image || '',
      explanation: q.explanation || '',
      options: finalOpts.map((opt: any, optIdx: number) => {
        const label = typeof opt === 'string' ? opt : (opt?.text || `Option ${optIdx + 1}`);
        return {
          id: optIdx.toString(),
          text: label,
          isCorrect: meta.isPoll ? true : meta.correctIndices.includes(optIdx),
        };
      }),
      correctAnswer: meta.correctAnswer,
      correctIndex: meta.correctIndex,
      correctIndices: meta.correctIndices,
      timeLimit: Number(q.timeLimit) || 30,
      points: meta.isPoll ? 0 : (Number(q.points) || 1000),
    };
  });
}

function resolveSession(socket: IOSocket, payload: any): any {
  // 1. Try 6-digit code explicitly provided
  const candidateCode =
    (payload as any)?.code ||
    (typeof payload?.sessionId === 'string' && payload.sessionId.trim().length === 6
      ? payload.sessionId.trim()
      : undefined);
  if (candidateCode) {
    const s = sessionManager.findByCode(String(candidateCode).toUpperCase());
    if (s) return s;
  }

  // 2. Try sessionId as UUID or secondary lookup
  if (payload?.sessionId) {
    const s = sessionManager.getSession(payload.sessionId);
    if (s) return s;
    const sByCode = sessionManager.findByCode(String(payload.sessionId).toUpperCase());
    if (sByCode) return sByCode;
    const sByQuiz = sessionManager.findByQuizId(payload.sessionId);
    if (sByQuiz) return sByQuiz;
  }

  // 3. Try quizId
  if ((payload as any)?.quizId) {
    const s = sessionManager.findByQuizId((payload as any).quizId);
    if (s) return s;
  }

  // 4. Try socket.data.sessionId from socket session state
  if (socket.data.sessionId) {
    const s = sessionManager.getSession(socket.data.sessionId);
    if (s) return s;
  }

  return undefined;
}

export function registerSessionHandlers(io: IOServer, socket: IOSocket): void {
  // ─── Create Session ───────────────────────────────────────────────────

  socket.on('create-session', async (payload: CreateSessionPayload) => {
    const gameMode = (payload as any).gameMode === 'team' ? 'team' : 'classic';

    // Allow host to resume existing active session for this quiz or PIN code
    let session: any = undefined;
    if (!(payload as any).forceNew) {
      if ((payload as any).code) {
        session = sessionManager.findByCode(String((payload as any).code).toUpperCase());
      } else if ((payload as any).sessionId) {
        session = sessionManager.getSession((payload as any).sessionId);
      }
      if (!session && payload.quizId) {
        session = sessionManager.findByQuizId(payload.quizId);
      }
    }

    const isResumed = !!session && session.status !== SessionStatus.FINISHED;
    if (!isResumed) {
      session = sessionManager.createSession(payload.quizId, payload.hostId, gameMode);
    }

    session.hostSocketId = socket.id;

    if ((payload as any).mysteryVault) {
      sessionManager.configureMysteryVault(session.id, (payload as any).mysteryVault);
    }

    // Join both session UUID and 6-digit PIN room for universal message delivery
    socket.join(session.id);
    socket.join(session.code);
    socket.data.sessionId = session.id;
    socket.data.role = 'host';

    let quizTitle = (payload as any).quizTitle || 'Interactive Classroom Quiz';
    let totalQuestions = 0;
    let attachedRosterId = (payload as any).rosterId;

    // 1. If payload contains direct questions from host state, adapt immediately
    const rawPayloadQuestions = (payload as any).questions;
    if (Array.isArray(rawPayloadQuestions) && rawPayloadQuestions.length > 0) {
      const adapted = adaptQuestionsToSharedQuiz(rawPayloadQuestions);
      if (adapted.length > 0) {
        sessionManager.setQuiz(session.id, {
          id: session.quizId,
          title: quizTitle,
          description: '',
          questions: adapted,
          createdBy: payload.hostId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          tags: [(payload as any).subject, (payload as any).courseCode].filter(Boolean),
          settings: DEFAULT_QUIZ_SETTINGS,
        });
        totalQuestions = adapted.length;
      }
    }

    // 2. Also query Quiz from MongoDB to enrich or ensure complete persistence
    try {
      if (payload.quizId && mongoose.isValidObjectId(payload.quizId)) {
        const dbQuiz = await Quiz.findById(payload.quizId);
        if (dbQuiz) {
          quizTitle = dbQuiz.title;
          if (!attachedRosterId && dbQuiz.rosterId) {
            attachedRosterId = dbQuiz.rosterId;
          }

          const adapted = adaptQuestionsToSharedQuiz(dbQuiz.questions);
          if (adapted.length > 0) {
            totalQuestions = adapted.length;
            sessionManager.setQuiz(session.id, {
              id: dbQuiz._id.toString(),
              title: dbQuiz.title,
              description: dbQuiz.description || '',
              questions: adapted,
              createdBy: dbQuiz.teacherId?.toString() || payload.hostId,
              createdAt: dbQuiz.createdAt?.toISOString() || new Date().toISOString(),
              updatedAt: dbQuiz.updatedAt?.toISOString() || new Date().toISOString(),
              tags: [dbQuiz.subject, dbQuiz.courseCode].filter(Boolean),
              settings: DEFAULT_QUIZ_SETTINGS,
            });
          }
        }
      }
    } catch (err) {
      console.warn('[ALIX Realtime] Could not fetch quiz from DB for session:', err);
    }

    // 3. Fallback: if session still has no questions, ensure a default active learning question
    const currentQuiz = sessionManager.getSession(session.id)?.quiz;
    if (!currentQuiz || !currentQuiz.questions || currentQuiz.questions.length === 0) {
      const defaultQuestions = adaptQuestionsToSharedQuiz([
        {
          id: 'q-default-1',
          text: 'Welcome to ALIX Live! Which principle is most essential for real-time collaborative learning?',
          timeLimit: 30,
          points: 1000,
          options: ['Immediate active feedback', 'Passive observation', 'Rote memorization', 'Delayed scoring'],
          correctIndex: 0,
        },
      ]);
      sessionManager.setQuiz(session.id, {
        id: 'default-quiz',
        title: quizTitle,
        description: '',
        questions: defaultQuestions,
        createdBy: payload.hostId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tags: ['Active Learning'],
        settings: DEFAULT_QUIZ_SETTINGS,
      });
      totalQuestions = defaultQuestions.length;
    }

    // Persist session to MongoDB GameSessionModel
    try {
      await GameSessionModel.findOneAndUpdate(
        { pin: session.code },
        {
          pin: session.code,
          quizId: mongoose.isValidObjectId(payload.quizId) ? payload.quizId : undefined,
          teacherId: mongoose.isValidObjectId(payload.hostId) ? payload.hostId : undefined,
          rosterId: mongoose.isValidObjectId(attachedRosterId) ? attachedRosterId : undefined,
          requireRoster: !!attachedRosterId,
          isLocked: false,
          status: 'waiting',
          gameMode: session.gameMode,
          participants: [],
          responses: [],
        },
        { upsert: true, new: true }
      );
    } catch (err) {
      console.warn('[ALIX Realtime] Could not persist session doc:', err);
    }

    socket.emit('session-created', {
      sessionId: session.id,
      code: session.code,
      gameMode: session.gameMode,
      teams: session.teams,
      mysteryVault: session.mysteryVault,
      isResumed,
      status: session.status,
      currentQuestionIndex: session.currentQuestionIndex,
    } as any);

    // If resumed, immediately sync already-joined players back to the host
    if (isResumed && Array.isArray(session.players) && session.players.length > 0) {
      session.players.forEach((p: any) => {
        socket.emit('player-joined', {
          player: p,
          playerCount: session.players.length,
          gameMode: session.gameMode,
          teams: session.teams,
          teamLeaderboard: sessionManager.getTeamLeaderboard(session.id),
        } as any);
      });
    }

    // If session was already playing, also deliver current question state to host
    if (isResumed && session.status === SessionStatus.PLAYING && session.currentQuestionIndex >= 0 && session.quiz) {
      const activeQ = session.quiz.questions[session.currentQuestionIndex];
      if (activeQ) {
        socket.emit('question-started', {
          question: activeQ,
          questionIndex: session.currentQuestionIndex,
          totalQuestions: session.quiz.questions.length,
          timeLimit: activeQ.timeLimit || 30,
          remaining: typeof (session as any).questionRemaining === 'number'
            ? (session as any).questionRemaining
            : (activeQ.timeLimit || 30),
        } as any);
      }
    }

    console.log(`[ALIX] Session ${isResumed ? 'resumed' : 'created'}: ${session.code} (${session.id}) [Mode: ${session.gameMode}] for quiz "${quizTitle}" (${totalQuestions} Qs)`);
  });

  // ─── Join Session ─────────────────────────────────────────────────────

  socket.on('join-session', async (payload: JoinSessionPayload) => {
    const session = sessionManager.findByCode(payload.code);

    if (!session) {
      socket.emit('error', { message: 'Session not found', code: 'SESSION_NOT_FOUND' });
      return;
    }

    const sessionPin = payload.code.toUpperCase();
    const rollNo = (payload as any).rollNo ? String((payload as any).rollNo).trim().toUpperCase() : '';

    // If session has already finished, immediately send game-ended to student
    if (session.status === SessionStatus.FINISHED) {
      const leaderboard = sessionManager.getLeaderboard(session.id);
      const players = session.players;
      socket.emit('game-ended', {
        finalLeaderboard: leaderboard,
        sessionSummary: {
          totalQuestions: session.quiz?.questions.length ?? 0,
          totalPlayers: players.length,
          averageScore:
            players.length > 0
              ? Math.round(players.reduce((sum: number, p: any) => sum + p.score, 0) / players.length)
              : 0,
          highestScore: players.length > 0 ? Math.max(...players.map((p: any) => p.score)) : 0,
          completionRate: 1,
        },
      });
      return;
    }

    // Anti-Proxy validation against MongoDB session document
    try {
      const sessionDoc = await GameSessionModel.findOne({ pin: sessionPin });
      if (sessionDoc?.status === 'completed') {
        const leaderboard = sessionManager.getLeaderboard(session.id);
        const players = session.players;
        socket.emit('game-ended', {
          finalLeaderboard: leaderboard,
          sessionSummary: {
            totalQuestions: session.quiz?.questions.length ?? 0,
            totalPlayers: players.length,
            averageScore:
              players.length > 0
                ? Math.round(players.reduce((sum: number, p: any) => sum + p.score, 0) / players.length)
                : 0,
            highestScore: players.length > 0 ? Math.max(...players.map((p: any) => p.score)) : 0,
            completionRate: 1,
          },
        });
        return;
      }
      if (sessionDoc?.isLocked) {
        socket.emit('error', {
          message: 'The instructor has locked this session. No new joiners are permitted.',
          code: 'SESSION_LOCKED',
        });
        return;
      }

      if (sessionDoc?.requireRoster && sessionDoc?.rosterId) {
        if (!rollNo) {
          socket.emit('error', {
            message: 'An institutional Roll Number is required to join this course section.',
            code: 'ROLL_NO_REQUIRED',
          });
          return;
        }

        // Prevent duplicate login on second device
        const alreadyInSession = sessionDoc.participants.some(
          (p: any) => p.rollNo?.toUpperCase() === rollNo
        );
        if (alreadyInSession) {
          socket.emit('error', {
            message: `Roll Number ${rollNo} is already taking this quiz on another device.`,
            code: 'DUPLICATE_ROLL_NO',
          });
          return;
        }
      }
    } catch (err) {
      console.warn('[ALIX Realtime] Anti-proxy verification check failed:', err);
    }

    const isReconnecting = session.players.some((p) => {
      if (rollNo && (p as any).rollNo && (p as any).rollNo.toUpperCase() === rollNo) return true;
      return (payload.playerName || '').trim() && p.name.trim().toLowerCase() === (payload.playerName || '').trim().toLowerCase();
    });

    if (session.status !== SessionStatus.WAITING && !session.settings.allowLateJoin && !isReconnecting) {
      socket.emit('error', { message: 'Session already in progress', code: 'SESSION_STARTED' });
      return;
    }

    if (session.players.length >= session.settings.maxPlayers && !isReconnecting) {
      socket.emit('error', { message: 'Session is full', code: 'SESSION_FULL' });
      return;
    }

    const chosenAvatar = (payload as any).avatarId || (payload as any).avatar || 'fox';
    const player = sessionManager.addPlayer(
      session.id,
      socket.id,
      payload.playerName,
      chosenAvatar,
      rollNo || undefined,
      (payload as any).teamId,
      (payload as any).teamName,
      (payload as any).teamColor
    );

    if (!player) {
      socket.emit('error', { message: 'Could not join session', code: 'JOIN_FAILED' });
      return;
    }

    socket.join(session.id);
    socket.join(session.code);
    socket.data.sessionId = session.id;
    socket.data.role = 'player';
    socket.data.playerId = player.id;

    // Record participant with rollNo in MongoDB (update if reconnecting, push if new)
    try {
      const matchCriteria = rollNo
        ? { pin: sessionPin, 'participants.rollNo': rollNo }
        : { pin: sessionPin, 'participants.name': payload.playerName };
      const existingDoc = await GameSessionModel.findOne(matchCriteria);
      if (existingDoc) {
        await GameSessionModel.updateOne(
          matchCriteria,
          {
            $set: {
              'participants.$.socketId': socket.id,
              'participants.$.avatarId': chosenAvatar,
              'participants.$.teamId': player.teamId,
              'participants.$.teamName': player.teamName,
              'participants.$.teamColor': player.teamColor,
            },
          }
        );
      } else {
        await GameSessionModel.findOneAndUpdate(
          { pin: sessionPin },
          {
            $push: {
              participants: {
                socketId: socket.id,
                name: payload.playerName,
                rollNo: rollNo || undefined,
                avatarId: chosenAvatar,
                teamId: player.teamId,
                teamName: player.teamName,
                teamColor: player.teamColor,
                score: 0,
                streak: 0,
                joinedAt: new Date(),
              },
            },
          }
        );
      }
    } catch (err) {
      console.warn('[ALIX Realtime] Could not save participant to DB:', err);
    }

    const joinPayload = {
      player,
      playerCount: session.players.length,
      gameMode: session.gameMode,
      teams: session.teams,
      teamLeaderboard: sessionManager.getTeamLeaderboard(session.id),
    };

    io.to(session.id).emit('player-joined', joinPayload as any);
    io.to(session.code).emit('player-joined', joinPayload as any);

    // If game is already actively streaming questions, deliver current question to this late joiner or refreshing student
    if (session.status === SessionStatus.PLAYING && session.currentQuestionIndex >= 0 && session.quiz) {
      const activeQ = session.quiz.questions[session.currentQuestionIndex];
      if (activeQ) {
        const remainingSeconds = typeof (session as any).questionRemaining === 'number'
          ? (session as any).questionRemaining
          : (session as any).questionStartedAt
          ? Math.max(0, (activeQ.timeLimit || 30) - Math.floor((Date.now() - (session as any).questionStartedAt) / 1000))
          : (activeQ.timeLimit || 30);

        const activeMeta = resolveQuestionMeta(activeQ);
        socket.emit('question-started', {
          question: {
            id: activeQ.id,
            text: activeQ.text,
            type: activeMeta.type,
            questionType: activeMeta.questionType,
            allowMultiple: activeMeta.isMulti,
            options: (activeQ.options || []).map((o: any, oIdx: number) => ({
              id: o?.id ?? oIdx.toString(),
              text: typeof o === 'string' ? o : (o?.text || `Option ${oIdx + 1}`),
            })),
            timeLimit: activeQ.timeLimit,
            points: activeQ.points,
            image: (activeQ as any).image || (activeQ as any).mediaUrl,
            mediaUrl: (activeQ as any).mediaUrl || (activeQ as any).image,
            explanation: activeQ.explanation,
          },
          questionIndex: session.currentQuestionIndex,
          totalQuestions: session.quiz.questions.length,
          timeLimit: activeQ.timeLimit,
          remaining: remainingSeconds,
          colorOnly: Boolean((session as any).colorOnlyButtons),
        } as any);
        socket.emit('timer-tick', {
          remaining: remainingSeconds,
          total: activeQ.timeLimit,
        });
      }
    }

    // If a Mystery Vault round is currently active, deliver state to the reconnecting/joining player
    if (session.vaultRound && (session.vaultRound.status === 'selecting' || session.vaultRound.status === 'revealed')) {
      socket.emit('mystery-vault-started', {
        roundIndex: session.vaultRound.roundIndex,
        roundId: session.vaultRound.roundId,
        questionIndex: session.vaultRound.questionIndex,
        durationSeconds: session.vaultRound.durationSeconds,
        timeLimitSeconds: session.vaultRound.durationSeconds,
        vaultCount: 3,
        eligible: true,
        settings: session.mysteryVault,
      });

      if (session.vaultRound.selections[socket.id]) {
        const sel = session.vaultRound.selections[socket.id];
        socket.emit('vault-reward-revealed', {
          roundIndex: session.vaultRound.roundIndex,
          roundId: session.vaultRound.roundId,
          vaultIndex: sel.vaultIndex,
          outcome: sel.outcome,
          currentScore: player.score,
          totalScore: player.score,
          activeBuffs: player.activeBuffs || { activeShields: 0, activeStreakSavers: 0 },
        });
      }
    }

    console.log(`[ALIX] Player "${player.name}" (${rollNo || 'Guest'}) joined session ${session.code}`);
  });

  // ─── Player Select / Switch Team (Team Mode) ──────────────────────────

  socket.on('select-team', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;
    const teamId = payload?.teamId;
    if (!teamId) return;

    const updated = sessionManager.setPlayerTeam(session.id, socket.id, teamId);
    if (updated) {
      const updatePayload = {
        player: updated,
        playerCount: session.players.length,
        gameMode: session.gameMode,
        teams: session.teams,
        teamLeaderboard: sessionManager.getTeamLeaderboard(session.id),
      };
      io.to(session.id).emit('player-joined', updatePayload as any);
      io.to(session.code).emit('player-joined', updatePayload as any);
      console.log(`[ALIX] Player "${updated.name}" selected squad "${updated.teamName}" in PIN ${session.code}`);
    }
  });

  // ─── Teacher Configure Teams (Team Mode Capacity & Count) ─────────────

  socket.on('configure-teams', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;
    const teamCount = Number(payload?.teamCount) || 4;
    const maxMembersPerTeam = Number(payload?.maxMembersPerTeam) || 0;
    const customTeams = payload?.teams;

    const updatedTeams = sessionManager.configureTeams(session.id, teamCount, maxMembersPerTeam, customTeams);

    // Sync with MongoDB
    GameSessionModel.findOneAndUpdate(
      { pin: session.code },
      { teamCount, maxMembersPerTeam }
    ).catch(() => {});

    const teamsPayload = {
      teams: updatedTeams,
      teamCount,
      maxMembersPerTeam,
      teamLeaderboard: sessionManager.getTeamLeaderboard(session.id),
    };
    io.to(session.id).emit('teams-updated', teamsPayload as any);
    io.to(session.code).emit('teams-updated', teamsPayload as any);
    console.log(`[ALIX] Teams configured for PIN ${session.code}: ${teamCount} squads, cap: ${maxMembersPerTeam || 'unlimited'}`);
  });

  // ─── Active Learning: Mazur Peer Instruction Consensus Round ──────────

  socket.on('trigger-peer-instruction', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;
    const duration = Number(payload?.duration) || 45;
    const questionIndex = session.currentQuestionIndex;

    session.isPeerDiscussionActive = true;
    setTimeout(() => {
      session.isPeerDiscussionActive = false;
    }, duration * 1000);

    const peerPayload = { duration, questionIndex, allowRevote: true };
    io.to(session.id).emit('peer-instruction-started', peerPayload);
    io.to(session.code).emit('peer-instruction-started', peerPayload);
    console.log(`[ALIX] Peer Instruction (Mazur ConcepTest) triggered for Q${questionIndex + 1} (${duration}s) in PIN ${session.code}`);
  });

  // ─── Active Learning: Broadcast AI Misconception Flashcard ────────────

  socket.on('broadcast-concept-card', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;
    const concept = payload?.concept;
    if (!concept) return;

    io.to(session.id).emit('concept-card-received', { concept });
    io.to(session.code).emit('concept-card-received', { concept });
    console.log(`[ALIX] AI Concept Card broadcasted to all students in PIN ${session.code}: "${concept.title}"`);
  });

  // ─── Start Game ───────────────────────────────────────────────────────

  socket.on('start-game', (payload: StartGamePayload) => {
    const session = resolveSession(socket, payload);

    if (!session) {
      console.warn('[ALIX Realtime] Session not found for launch with payload:', payload);
      socket.emit('error', { message: 'Session not found for launch', code: 'SESSION_NOT_FOUND' });
      return;
    }

    // Re-bind host authorization
    session.hostSocketId = socket.id;

    if ((payload as any).mysteryVault) {
      sessionManager.configureMysteryVault(session.id, (payload as any).mysteryVault);
    }
    socket.data.sessionId = session.id;
    socket.data.role = 'host';

    // If payload contains questions, update session.quiz so latest questions from host are always live
    const incomingQuestions = (payload as any).questions;
    if (Array.isArray(incomingQuestions) && incomingQuestions.length > 0) {
      const adapted = adaptQuestionsToSharedQuiz(incomingQuestions);
      if (adapted.length > 0) {
        sessionManager.setQuiz(session.id, {
          id: session.quizId || 'session-quiz',
          title: (payload as any).quizTitle || session.quiz?.title || 'Interactive Classroom Quiz',
          description: '',
          questions: adapted,
          createdBy: session.hostId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          tags: ['Active Learning'],
          settings: DEFAULT_QUIZ_SETTINGS,
        });
      }
    }

    sessionManager.startGame(session.id);

    io.to(session.id).emit('session-status', { status: session.status });
    io.to(session.code).emit('session-status', { status: session.status });

    // Send first question
    sendNextQuestion(io, session.id);

    console.log(`[ALIX] Game started: PIN ${session.code} (${session.id}) with ${session.quiz?.questions?.length || 0} Qs`);
  });

  // ─── Next Question ────────────────────────────────────────────────────

  socket.on('next-question', (payload: NextQuestionPayload) => {
    const session = resolveSession(socket, payload);

    if (!session) return;

    // Only the host can advance questions — reject if this socket is a player
    if (session.hostSocketId && session.hostSocketId !== socket.id) {
      const isPlayer = session.players.some((p: any) => p.id === socket.id);
      if (isPlayer) return; // silently ignore student attempting to advance
    }

    session.hostSocketId = socket.id;

    if ((payload as any).mysteryVault) {
      sessionManager.configureMysteryVault(session.id, (payload as any).mysteryVault);
    }
    socket.data.sessionId = session.id;
    socket.data.role = 'host';

    if (typeof (payload as any)?.questionIndex === 'number') {
      session.currentQuestionIndex = (payload as any).questionIndex - 1;
    }

    sendNextQuestion(io, session.id);
  });

  // ─── Sync Timer from Host Teacher ─────────────────────────────────────

  (socket as any).on('sync-timer', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;

    // Only the host can sync the timer
    if (session.hostSocketId && session.hostSocketId !== socket.id) {
      const isPlayer = session.players.some((p: any) => p.id === socket.id);
      if (isPlayer) return;
    }

    if (typeof payload?.remaining === 'number') {
      (session as any).questionRemaining = payload.remaining;
      (session as any).questionTotal = payload.total || 30;
      io.to(session.id).emit('timer-tick', { remaining: payload.remaining, total: payload.total || 30 });
      io.to(session.code).emit('timer-tick', { remaining: payload.remaining, total: payload.total || 30 });

      // NOTE: Do NOT emit answers-revealed here. The host emits 'reveal-answers'
      // separately when timer reaches 0 (which triggers the full reveal with
      // correctIndex, distribution, and per-player deferred results).
    }
  });

  // ─── Host Reveal Answers (Timer ended or "Show Answers" clicked) ───────

  (socket as any).on('reveal-answers', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;

    // Only the host can reveal answers
    if (session.hostSocketId && session.hostSocketId !== socket.id) {
      const isPlayer = session.players.some((p: any) => p.id === socket.id);
      if (isPlayer) return;
    }

    (session as any).questionRemaining = 0;
    io.to(session.id).emit('timer-tick', { remaining: 0, total: 30 });
    io.to(session.code).emit('timer-tick', { remaining: 0, total: 30 });

    const activeQ = session.quiz?.questions[session.currentQuestionIndex];
    const answers = activeQ ? session.players.flatMap((p: any) =>
      p.answers.filter((a: any) => a.questionId === activeQ.id),
    ) : [];

    const distribution: Record<string, number> = {};
    if (activeQ?.options) {
      for (let optIdx = 0; optIdx < activeQ.options.length; optIdx++) {
        const optId = optIdx.toString();
        distribution[optId] = answers.filter((a: any) => {
          if (Array.isArray(a.answer)) return a.answer.map(String).includes(optId);
          if (typeof a.answer === 'string' && a.answer.includes(',')) {
            return a.answer.split(',').map((s: string) => s.trim()).includes(optId);
          }
          return String(a.answer).trim() === optId;
        }).length;
      }
    }

    const cIdx = typeof (activeQ as any)?.correctIndex === 'number'
      ? (activeQ as any).correctIndex
      : typeof payload?.correctIndex === 'number'
      ? payload.correctIndex
      : !isNaN(Number(activeQ?.correctAnswer))
      ? Number(activeQ?.correctAnswer)
      : 0;

    const cIndices = Array.isArray((activeQ as any)?.correctIndices) && (activeQ as any).correctIndices.length > 0
      ? (activeQ as any).correctIndices
      : Array.isArray(payload?.correctIndices) && payload.correctIndices.length > 0
      ? payload.correctIndices
      : [cIdx];

    const qNum = session.currentQuestionIndex + 1;
    const totalQ = session.quiz?.questions.length || 0;
    const isVaultDue =
      Boolean(session.mysteryVault?.enabled) &&
      qNum % (session.mysteryVault?.frequency || 3) === 0 &&
      qNum < totalQ;

    const revealPayload = {
      questionIndex: session.currentQuestionIndex,
      correctIndex: cIdx,
      correctAnswer: cIndices.length > 1 ? cIndices.map(String).sort().join(',') : cIdx.toString(),
      correctIndices: cIndices,
      isVaultDue,
      mysteryVaultSettings: session.mysteryVault,
      questionResults: {
        questionId: activeQ?.id,
        correctCount: answers.filter((a: any) => a.correct).length,
        totalCount: answers.length,
        distribution,
      },
    };

    (io.to(session.id) as any).emit('answers-revealed', revealPayload);
    (io.to(session.code) as any).emit('answers-revealed', revealPayload);

    const updatePayload = {
      leaderboard: sessionManager.getLeaderboard(session.id),
      teamLeaderboard: sessionManager.getTeamLeaderboard(session.id),
      gameMode: session.gameMode,
      questionResults: revealPayload.questionResults,
    };
    io.to(session.id).emit('leaderboard-update', updatePayload);
    io.to(session.code).emit('leaderboard-update', updatePayload);
  });

  // ─── Host Instant Question Advance ────────────────────────────────────

  (socket as any).on('host-question-advance', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;

    // Only the host can advance questions
    if (session.hostSocketId && session.hostSocketId !== socket.id) {
      const isPlayer = session.players.some((p: any) => p.id === socket.id);
      if (isPlayer) return;
    }

    session.hostSocketId = socket.id;

    if ((payload as any).mysteryVault) {
      sessionManager.configureMysteryVault(session.id, (payload as any).mysteryVault);
    }
    socket.data.sessionId = session.id;
    socket.data.role = 'host';

    const qIdx = typeof payload?.questionIndex === 'number' ? payload.questionIndex : (session.currentQuestionIndex + 1);
    session.currentQuestionIndex = qIdx;
    session.isPeerDiscussionActive = false;
    (session as any).questionStartedAt = Date.now();

    const incomingQ = payload.question;
    const timeLimit = Number(payload.timeLimit) || Number(incomingQ?.timeLimit) || 30;
    (session as any).questionRemaining = timeLimit;

    // Authoritatively sync session.quiz.questions[qIdx] from incomingQ
    if (incomingQ) {
      if (!session.quiz) {
        session.quiz = {
          id: session.quizId || 'live-quiz',
          title: session.quiz?.title || 'Interactive Quiz',
          questions: [],
        } as any;
      }
      if (!Array.isArray(session.quiz.questions)) {
        session.quiz.questions = [];
      }

      const rawOpts = Array.isArray(incomingQ.options) ? incomingQ.options : [];
      const nonBlank = rawOpts.filter((o: any) => {
        const txt = typeof o === 'string' ? o : o?.text;
        return txt !== undefined && String(txt).trim().length > 0;
      });
      const finalOpts = nonBlank.length >= 2 ? nonBlank : rawOpts;

      const incomingMeta = resolveQuestionMeta(incomingQ);
      const cIdx = incomingMeta.correctIndex;
      const cIndices = incomingMeta.correctIndices;

      session.quiz.questions[qIdx] = {
        id: incomingQ.id || `q-${qIdx + 1}`,
        text: incomingQ.text,
        type: incomingMeta.type,
        questionType: incomingMeta.questionType,
        allowMultiple: incomingMeta.isMulti,
        image: incomingQ.image || incomingQ.mediaUrl || '',
        mediaUrl: incomingQ.mediaUrl || incomingQ.image || '',
        options: finalOpts.map((opt: any, oIdx: number) => {
          const label = typeof opt === 'string' ? opt : (opt?.text || `Option ${oIdx + 1}`);
          return { id: oIdx.toString(), text: label, isCorrect: incomingMeta.isPoll ? true : cIndices.includes(oIdx) };
        }),
        correctIndex: cIdx,
        correctIndices: cIndices,
        correctAnswer: incomingMeta.correctAnswer,
        timeLimit,
        points: incomingMeta.isPoll ? 0 : (Number(incomingQ.points) || 1000),
      } as any;
    }
    (session as any).questionRemaining = timeLimit;

    const rawOpts = Array.isArray(incomingQ?.options) ? incomingQ.options : [];
    const nonBlank = rawOpts.filter((o: any) => {
      const txt = typeof o === 'string' ? o : o?.text;
      return txt !== undefined && String(txt).trim().length > 0;
    });
    const finalOpts = nonBlank.length >= 2 ? nonBlank : rawOpts;
    const broadcastMeta = resolveQuestionMeta(incomingQ || session.quiz?.questions?.[qIdx]);

    const questionPayload = {
      question: {
        id: incomingQ?.id || `q-${qIdx + 1}`,
        text: incomingQ?.text || `Question ${qIdx + 1}`,
        type: broadcastMeta.type,
        questionType: broadcastMeta.questionType,
        allowMultiple: broadcastMeta.isMulti,
        image: incomingQ?.image || incomingQ?.mediaUrl || '',
        mediaUrl: incomingQ?.mediaUrl || incomingQ?.image || '',
        options: finalOpts.map((opt: any, oIdx: number) => {
          const label = typeof opt === 'string' ? opt : (opt?.text || `Option ${oIdx + 1}`);
          return { id: oIdx.toString(), text: label };
        }),
        timeLimit,
        points: broadcastMeta.isPoll ? 0 : (Number(incomingQ?.points) || 1000),
      },
      questionIndex: qIdx,
      totalQuestions: payload.totalQuestions || session.quiz?.questions?.length || 1,
      timeLimit,
      remaining: timeLimit,
      colorOnly: Boolean(payload?.colorOnly ?? (session as any).colorOnlyButtons),
    };

    if (payload?.colorOnly !== undefined) {
      (session as any).colorOnlyButtons = Boolean(payload.colorOnly);
    }

    io.to(session.id).emit('question-started', questionPayload as any);
    io.to(session.code).emit('question-started', questionPayload as any);
  });

  // ─── Host Toggle Projector / Color-Only Mode ──────────────────────────

  (socket as any).on('set-display-mode', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;
    (session as any).colorOnlyButtons = Boolean(payload?.colorOnly);
    (io.to(session.id) as any).emit('display-mode-changed', { colorOnly: Boolean(payload?.colorOnly) });
    (io.to(session.code) as any).emit('display-mode-changed', { colorOnly: Boolean(payload?.colorOnly) });
  });

  // ─── Host Live Leaderboard Reveal ─────────────────────────────────────

  (socket as any).on('host-show-leaderboard', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;
    session.hostSocketId = socket.id;

    if ((payload as any).mysteryVault) {
      sessionManager.configureMysteryVault(session.id, (payload as any).mysteryVault);
    }
    socket.data.sessionId = session.id;
    socket.data.role = 'host';

    const leaderboard = sessionManager.getLeaderboard(session.id);
    const teamLeaderboard = sessionManager.getTeamLeaderboard(session.id);
    const leaderboardPayload = {
      leaderboard,
      teamLeaderboard,
      gameMode: session.gameMode,
      sessionId: session.id,
      code: session.code,
    };

    (io.to(session.id) as any).emit('show-leaderboard', leaderboardPayload);
    (io.to(session.code) as any).emit('show-leaderboard', leaderboardPayload);
  });

  // ─── Mystery Vault Realtime Handlers ──────────────────────────────────

  (socket as any).on('configure-mystery-vault', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;

    const updated = sessionManager.configureMysteryVault(session.id, payload.settings || {});
    if (updated) {
      (io.to(session.id) as any).emit('mystery-vault-configured', { settings: updated });
      (io.to(session.code) as any).emit('mystery-vault-configured', { settings: updated });

      GameSessionModel.findOneAndUpdate(
        { pin: session.code },
        { $set: { mysteryVaultSettings: updated } }
      ).catch(() => {});
    }
  });

  (socket as any).on('host-start-vault', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;

    // Update authoritative host socket ID and ensure mystery vault is enabled
    session.hostSocketId = socket.id;

    if ((payload as any).mysteryVault) {
      sessionManager.configureMysteryVault(session.id, (payload as any).mysteryVault);
    }
    session.mysteryVault.enabled = true;
    if (payload?.settings) {
      session.mysteryVault = { ...session.mysteryVault, ...payload.settings, enabled: true };
    }
    if (typeof payload?.durationSeconds === 'number') {
      session.mysteryVault.durationSeconds = payload.durationSeconds;
    }

    const round = sessionManager.startMysteryVaultRound(
      session.id,
      typeof payload?.questionIndex === 'number' ? payload.questionIndex : session.currentQuestionIndex
    );
    if (!round) return;

    const startedPayload = {
      roundIndex: round.roundIndex,
      roundId: round.roundId,
      questionIndex: round.questionIndex,
      durationSeconds: round.durationSeconds,
      timeLimitSeconds: round.durationSeconds,
      vaultCount: 3,
      eligible: true,
      settings: session.mysteryVault,
    };

    io.to(session.id).emit('mystery-vault-started', startedPayload);
    io.to(session.code).emit('mystery-vault-started', startedPayload);

    // Direct emission to all player sockets to guarantee mobile screens transition
    for (const p of session.players) {
      if (p.isConnected && p.id) {
        io.to(p.id).emit('mystery-vault-started', startedPayload);
      }
    }
  });

  socket.on('select-vault', async (payload: { sessionId?: string; code?: string; roundIndex?: number; vaultIndex: number; idempotencyKey?: string }) => {
    const session = resolveSession(socket, payload);
    if (!session || !session.vaultRound || session.vaultRound.status !== 'selecting') {
      return;
    }

    const player = session.players.find((p: any) => p.id === socket.id);
    if (!player) return;

    const result = sessionManager.recordVaultSelection(session.id, socket.id, payload.vaultIndex);
    if (!result) return;

    // 1. Deliver authoritative reward reveal to the individual selecting student
    socket.emit('vault-reward-revealed', {
      roundIndex: result.round.roundIndex,
      roundId: result.round.roundId,
      vaultIndex: payload.vaultIndex,
      outcome: result.outcome,
      currentScore: player.score,
      totalScore: player.score,
      activeBuffs: player.activeBuffs || { activeShields: 0, activeStreakSavers: 0 },
    });

    // 2. Broadcast live selection progress counter to the room/host screen
    const selectedCount = Object.keys(result.round.selections).length;
    const totalEligible = result.round.eligiblePlayerIds.length;

    io.to(session.id).emit('vault-selection-update', {
      roundIndex: result.round.roundIndex,
      roundId: result.round.roundId,
      totalSelected: selectedCount,
      selectedCount,
      eligibleCount: totalEligible,
      totalEligible,
    });
    io.to(session.code).emit('vault-selection-update', {
      roundIndex: result.round.roundIndex,
      roundId: result.round.roundId,
      totalSelected: selectedCount,
      selectedCount,
      eligibleCount: totalEligible,
      totalEligible,
    });

    // 3. Persist transaction and player buffs in MongoDB
    if (result.isNew && result.transaction) {
      try {
        await GameSessionModel.findOneAndUpdate(
          { pin: session.code },
          {
            $push: { vaultTransactions: result.transaction },
            $set: {
              'participants.$[p].score': player.score,
              'participants.$[p].activeBuffs': player.activeBuffs,
              'participants.$[p].vaultPointsEarned': player.vaultPointsEarned,
              'participants.$[p].vaultPointsDeducted': player.vaultPointsDeducted,
            },
          },
          { arrayFilters: [{ 'p.socketId': socket.id }] }
        );
      } catch (err) {
        // quiet
      }
    }
  });

  (socket as any).on('host-reveal-vault', async (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session || !session.vaultRound) return;

    const closeRes = sessionManager.closeVaultSelection(session.id);
    if (!closeRes) return;

    // 1. Notify all connected devices that vault selection is closed
    io.to(session.id).emit('vault-selection-closed', { roundIndex: closeRes.round.roundIndex });
    io.to(session.code).emit('vault-selection-closed', { roundIndex: closeRes.round.roundIndex });

    // 2. Broadcast aggregate summary
    io.to(session.id).emit('vault-aggregate-summary', closeRes.summary);
    io.to(session.code).emit('vault-aggregate-summary', closeRes.summary);

    // 3. Persist round summary to MongoDB
    try {
      await GameSessionModel.findOneAndUpdate(
        { pin: session.code },
        { $push: { vaultRounds: closeRes.round } }
      );
    } catch (err) {
      // quiet
    }
  });

  (socket as any).on('host-skip-vault', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;

    const rIdx = session.vaultRound?.roundIndex ?? 0;
    sessionManager.skipVaultRound(session.id);

    io.to(session.id).emit('vault-round-completed', { roundIndex: rIdx, skipped: true });
    io.to(session.code).emit('vault-round-completed', { roundIndex: rIdx, skipped: true });
  });

  (socket as any).on('host-complete-vault', (payload: any) => {
    const session = resolveSession(socket, payload);
    if (!session) return;

    const rIdx = session.vaultRound?.roundIndex ?? 0;
    sessionManager.completeVaultRound(session.id);

    io.to(session.id).emit('vault-round-completed', { roundIndex: rIdx, skipped: false });
    io.to(session.code).emit('vault-round-completed', { roundIndex: rIdx, skipped: false });
  });

  // ─── Submit Answer ────────────────────────────────────────────────────

  socket.on('submit-answer', async (payload: SubmitAnswerPayload) => {
    const session = resolveSession(socket, payload);

    if (!session) {
      socket.emit('error', { message: 'Session not found for answer submission', code: 'SESSION_NOT_FOUND' });
      return;
    }

    const qById = session.quiz?.questions?.find((q: any) => q.id === payload.questionId);
    const currentQuestion = qById || session.quiz?.questions[session.currentQuestionIndex];
    if (!currentQuestion) return;

    const qMeta = resolveQuestionMeta(currentQuestion);
    const isPoll = qMeta.isPoll;
    const isMulti = qMeta.isMulti;

    let correct = false;
    if (isPoll) {
      correct = true; // All poll responses are considered valid participation
    } else if (isMulti) {
      const submittedAnswers: string[] = Array.isArray(payload.answer)
        ? (payload.answer as any[]).map((x) => String(x).trim()).filter(Boolean)
        : String(payload.answer).split(',').map((s) => s.trim()).filter(Boolean);

      const expectedAnswers: string[] = qMeta.correctIndices.map(String);

      const sortedSub = [...new Set(submittedAnswers)].sort();
      const sortedExp = [...new Set(expectedAnswers)].sort();
      correct = sortedSub.length === sortedExp.length && sortedSub.every((val, i) => val === sortedExp[i]);
    } else {
      const rawAns = String(payload.answer).trim();
      const numAns = Number(rawAns);
      const targetIdx = typeof (currentQuestion as any).correctIndex === 'number'
        ? (currentQuestion as any).correctIndex
        : !isNaN(Number(currentQuestion.correctAnswer))
        ? Number(currentQuestion.correctAnswer)
        : -1;

      // 1. Direct string comparison with correctAnswer
      if (rawAns.toLowerCase() === String(currentQuestion.correctAnswer).trim().toLowerCase()) {
        correct = true;
      }
      // 2. Numeric index match
      else if (!isNaN(numAns) && targetIdx >= 0 && numAns === targetIdx) {
        correct = true;
      }
      // 3. Option text match: does the answer match the text of the correct option?
      else if (targetIdx >= 0 && currentQuestion.options && currentQuestion.options[targetIdx]) {
        const correctOptText = typeof currentQuestion.options[targetIdx] === 'string'
          ? currentQuestion.options[targetIdx]
          : (currentQuestion.options[targetIdx] as any)?.text;
        if (correctOptText && rawAns.toLowerCase() === String(correctOptText).trim().toLowerCase()) {
          correct = true;
        }
      }
      // 4. Check if the submitted index has isCorrect: true in options array
      else if (!isNaN(numAns) && currentQuestion.options && currentQuestion.options[numAns]) {
        const chosenOpt = currentQuestion.options[numAns];
        if (typeof chosenOpt === 'object' && (chosenOpt as any)?.isCorrect === true) {
          correct = true;
        }
      }
      // 5. Check if the submitted text matches an option whose isCorrect is true
      else if (currentQuestion.options && Array.isArray(currentQuestion.options)) {
        const matchedOpt = currentQuestion.options.find((o: any) => {
          const txt = typeof o === 'string' ? o : o?.text;
          return txt && String(txt).trim().toLowerCase() === rawAns.toLowerCase();
        });
        if (matchedOpt && (typeof matchedOpt === 'object' ? (matchedOpt as any).isCorrect : false)) {
          correct = true;
        }
      }
    }

    let streak = 0;
    if (correct) {
      streak = sessionManager.getPlayerStreak(session.id, socket.id) + 1;
    } else {
      // Check if Streak Saver shield/flame is active to protect player's streak!
      const streakSaved = sessionManager.applyStreakSaver(session.id, socket.id);
      if (streakSaved) {
        streak = sessionManager.getPlayerStreak(session.id, socket.id);
      } else {
        streak = 0;
      }
    }

    const basePoints = isPoll
      ? 100 // Flat participation score for polls
      : calculateScore(
          correct,
          payload.timeMs,
          currentQuestion.timeLimit * 1000,
          streak,
        );

    // If correct and student holds an active multiplier (e.g. 2x double_points or 3x triple_boost), apply it!
    let finalPoints = basePoints;
    let multiplierApplied = 1;
    let multiplierTx: any = null;

    if (correct && basePoints > 0) {
      const multRes = sessionManager.applyMultiplierToAnswer(
        session.id,
        socket.id,
        basePoints,
        String(currentQuestion.id || session.currentQuestionIndex)
      );
      finalPoints = multRes.finalPoints;
      multiplierApplied = multRes.multiplierApplied;
      multiplierTx = multRes.transaction;
    }

    sessionManager.recordAnswer(session.id, socket.id, {
      questionId: payload.questionId,
      answer: payload.answer,
      timeMs: payload.timeMs,
      correct,
      points: finalPoints,
    });

    const player = session.players.find((p: any) => p.id === socket.id);

    try {
      const updateDoc: any = {
        $push: {
          responses: {
            questionId: payload.questionId,
            playerName: player?.name || 'Anonymous',
            rollNo: (player as any)?.rollNo,
            teamId: player?.teamId,
            teamName: player?.teamName,
            answer: payload.answer,
            isCorrect: correct,
            timeMs: payload.timeMs,
            pointsAwarded: finalPoints,
            submittedAt: new Date(),
          },
        },
      };

      if (multiplierTx) {
        updateDoc.$push.vaultTransactions = multiplierTx;
      }

      await GameSessionModel.findOneAndUpdate(
        { pin: session.code },
        updateDoc
      );
    } catch (err) {
      // quiet
    }

    const cIdx = typeof (currentQuestion as any).correctIndex === 'number'
      ? (currentQuestion as any).correctIndex
      : !isNaN(Number(currentQuestion.correctAnswer))
      ? Number(currentQuestion.correctAnswer)
      : 0;

    // Send real correctness + points to the individual student immediately.
    // The student's UI stays on "Answer Locked!" (phase='submitted') — it does
    // NOT reveal this data until the host fires 'answers-revealed', which is
    // the only event that transitions the student to the score screen.
    socket.emit('answer-result', {
      correct,
      points: finalPoints,
      streak,
      totalScore: player?.score ?? 0,
      correctAnswer: cIdx.toString(),
      multiplierApplied,
      activeBuffs: player?.activeBuffs,
    });

    // Broadcast live question submitted tally and updated distribution to room/host
    try {
      const answers = session.players.flatMap((p: any) =>
        p.answers.filter((a: any) => a.questionId === currentQuestion.id),
      );
      const distribution: Record<string, number> = {};
      const optsCount = currentQuestion.options?.length || 4;
      for (let optIdx = 0; optIdx < optsCount; optIdx++) {
        const optId = optIdx.toString();
        distribution[optId] = answers.filter((a: any) => {
          if (Array.isArray(a.answer)) return a.answer.map(String).includes(optId);
          if (typeof a.answer === 'string' && a.answer.includes(',')) {
            return a.answer.split(',').map((s: string) => s.trim()).includes(optId);
          }
          return String(a.answer).trim() === optId;
        }).length;
      }

      const liveUpdatePayload = {
        leaderboard: sessionManager.getLeaderboard(session.id),
        teamLeaderboard: sessionManager.getTeamLeaderboard(session.id),
        gameMode: session.gameMode,
        questionResults: {
          questionId: currentQuestion.id,
          correctCount: answers.filter((a: any) => a.correct).length,
          totalCount: answers.length,
          distribution,
        },
      };

      io.to(session.id).emit('leaderboard-update', liveUpdatePayload);
      io.to(session.code).emit('leaderboard-update', liveUpdatePayload);
    } catch {}
  });

  // ─── End Game ─────────────────────────────────────────────────────────

  socket.on('end-game', async (payload: EndGamePayload) => {
    const session = resolveSession(socket, payload);

    if (!session) {
      socket.emit('error', { message: 'Session not found for conclusion', code: 'SESSION_NOT_FOUND' });
      return;
    }

    sessionManager.endGame(session.id);

    try {
      await GameSessionModel.findOneAndUpdate(
        { pin: session.code },
        { status: 'completed' }
      );
    } catch (err) {
      // quiet
    }

    const leaderboard = sessionManager.getLeaderboard(session.id);
    const teamLeaderboard = sessionManager.getTeamLeaderboard(session.id);
    const players = session.players;

    const endPayload = {
      finalLeaderboard: leaderboard,
      teamLeaderboard,
      gameMode: session.gameMode,
      sessionSummary: {
        totalQuestions: session.quiz?.questions.length ?? 0,
        totalPlayers: players.length,
        averageScore:
          players.length > 0
            ? Math.round(players.reduce((sum: number, p: any) => sum + p.score, 0) / players.length)
            : 0,
        highestScore: players.length > 0 ? Math.max(...players.map((p: any) => p.score)) : 0,
        completionRate: 1,
      },
    };

    io.to(session.id).emit('game-ended', endPayload);
    io.to(session.code).emit('game-ended', endPayload);

    dispatchN8nEvent('session.completed', {
      pin: session.code,
      quizTitle: session.quiz?.title || 'Live Quiz Session',
      gameMode: session.gameMode,
      totalPlayers: players.length,
      totalQuestions: endPayload.sessionSummary.totalQuestions,
      averageScore: endPayload.sessionSummary.averageScore,
      highestScore: endPayload.sessionSummary.highestScore,
      topLeaderboard: leaderboard.slice(0, 10),
    }).catch(() => {});

    console.log(`[ALIX] Game ended: ${session.code}`);
  });

  // ─── Handle Disconnect ───────────────────────────────────────────────

  socket.on('disconnect', () => {
    const sessionId = socket.data.sessionId;
    if (!sessionId) return;

    const session = sessionManager.getSession(sessionId);
    if (!session) return;

    const player = session.players.find((p: any) => p.id === socket.id);
    if (player) {
      player.isConnected = false;
      io.to(sessionId).emit('player-disconnected', {
        playerId: player.id,
        playerName: player.name,
        playerCount: session.players.filter((p) => p.isConnected).length,
      });
    }
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sendNextQuestion(io: IOServer, sessionId: string): void {
  const session = sessionManager.getSession(sessionId);
  if (!session) return;

  // Clear any existing timer for this session
  const prevTimer = activeTimers.get(sessionId);
  if (prevTimer) {
    clearInterval(prevTimer);
    activeTimers.delete(sessionId);
  }

  // Ensure session has a valid quiz
  if (!session.quiz || !session.quiz.questions || session.quiz.questions.length === 0) {
    const fallbackQuestions = adaptQuestionsToSharedQuiz([
      {
        id: 'q-live-1',
        text: 'Classroom live session in progress. Which option represents active participatory learning?',
        timeLimit: 30,
        points: 1000,
        options: ['Immediate student response & engagement', 'Passive listening only', 'No feedback loop', 'Delayed paper grading'],
        correctIndex: 0,
      },
    ]);
    sessionManager.setQuiz(session.id, {
      id: 'fallback-quiz',
      title: 'Classroom Activity',
      description: '',
      questions: fallbackQuestions,
      createdBy: session.hostId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      tags: ['Live'],
      settings: DEFAULT_QUIZ_SETTINGS,
    });
  }

  session.currentQuestionIndex++;
  const activeQuiz = session.quiz;
  if (!activeQuiz || !activeQuiz.questions || activeQuiz.questions.length === 0) return;

  if (session.currentQuestionIndex >= activeQuiz.questions.length) {
    // No more questions — show leaderboard then end
    const leaderboard = sessionManager.getLeaderboard(sessionId);
    const endPayload = {
      finalLeaderboard: leaderboard,
      sessionSummary: {
        totalQuestions: activeQuiz.questions.length,
        totalPlayers: session.players.length,
        averageScore:
          session.players.length > 0
            ? Math.round(
                session.players.reduce((sum, p) => sum + p.score, 0) / session.players.length,
              )
            : 0,
        highestScore:
          session.players.length > 0 ? Math.max(...session.players.map((p) => p.score)) : 0,
        completionRate: 1,
      },
    };
    io.to(session.id).emit('game-ended', endPayload);
    io.to(session.code).emit('game-ended', endPayload);
    return;
  }

  const question = activeQuiz.questions[session.currentQuestionIndex];
  const bMeta = resolveQuestionMeta(question);

  const questionPayload = {
    question: {
      id: question.id,
      text: question.text,
      type: bMeta.type,
      questionType: bMeta.questionType,
      allowMultiple: bMeta.isMulti,
      image: (question as any).image || (question as any).mediaUrl || '',
      mediaUrl: (question as any).mediaUrl || (question as any).image || '',
      options: (question.options || []).map((o: any, oIdx: number) => ({
        id: o?.id ?? oIdx.toString(),
        text: typeof o === 'string' ? o : (o?.text || `Option ${oIdx + 1}`),
      })),
      timeLimit: question.timeLimit,
      points: question.points,
      explanation: question.explanation,
    },
    questionIndex: session.currentQuestionIndex,
    totalQuestions: activeQuiz.questions.length,
    timeLimit: question.timeLimit,
    colorOnly: Boolean((session as any).colorOnlyButtons),
  };

  console.log(`[ALIX] Broadcasting question ${session.currentQuestionIndex + 1}/${activeQuiz.questions.length} ("${question.text}") to room PIN ${session.code}`);

  // Broadcast to both session UUID and session PIN rooms
  io.to(session.id).emit('question-started', questionPayload as any);
  io.to(session.code).emit('question-started', questionPayload as any);
  if (session.hostSocketId) {
    io.to(session.hostSocketId).emit('question-started', questionPayload as any);
  }

  // Start countdown timer
  (session as any).questionStartedAt = Date.now();
  let remaining = question.timeLimit;
  (session as any).questionRemaining = remaining;
  const timerInterval = setInterval(() => {
    remaining--;
    (session as any).questionRemaining = remaining;
    io.to(session.id).emit('timer-tick', { remaining, total: question.timeLimit });
    io.to(session.code).emit('timer-tick', { remaining, total: question.timeLimit });

    if (remaining <= 0) {
      clearInterval(timerInterval);
      activeTimers.delete(sessionId);

      (io.to(session.id) as any).emit('answers-revealed', { questionIndex: session.currentQuestionIndex });
      (io.to(session.code) as any).emit('answers-revealed', { questionIndex: session.currentQuestionIndex });

      // Send leaderboard update
      const leaderboard = sessionManager.getLeaderboard(sessionId);
      const answers = session.players.flatMap((p) =>
        p.answers.filter((a) => a.questionId === question.id),
      );

      const distribution: Record<string, number> = {};
      for (const opt of question.options) {
        distribution[opt.id] = answers.filter((a) => {
          if (Array.isArray(a.answer)) {
            return a.answer.map(String).includes(opt.id);
          }
          if (typeof a.answer === 'string' && a.answer.includes(',')) {
            return a.answer.split(',').map((s: string) => s.trim()).includes(opt.id);
          }
          return String(a.answer).trim() === opt.id;
        }).length;
      }

      const updatePayload = {
        leaderboard,
        teamLeaderboard: sessionManager.getTeamLeaderboard(sessionId),
        gameMode: session.gameMode,
        questionResults: {
          questionId: question.id,
          correctCount: answers.filter((a) => a.correct).length,
          totalCount: answers.length,
          distribution,
        },
      };

      io.to(session.id).emit('leaderboard-update', updatePayload);
      io.to(session.code).emit('leaderboard-update', updatePayload);
    }
  }, 1000);

  activeTimers.set(sessionId, timerInterval);
}
