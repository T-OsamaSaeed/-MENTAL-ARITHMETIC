import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronRight,
  Hash,
  Home,
  Layers,
  Lock,
  LogOut,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Star,
  Target,
  Trash2,
  Trophy,
  UserPlus,
  UserRound,
  XCircle
} from 'lucide-react';
import confetti from 'canvas-confetti';
import logo from './assets/aren-logo-crop.jpeg';
import {
  STUDENT_LEVEL_KEYS,
  findStudentByLoginName,
  getStudentDataErrorMessage,
  loadStudentData,
  normalizeLoginName
} from './lib/studentData';
import { getStudentPracticeSummary, listPracticeSessions, savePracticeSession } from './lib/appwriteTracking';

const THEME_COLORS = ['#071f46', '#0b2147', '#ffffff', '#edf2f8'];
const LEGACY_STUDENT_NAME_STORAGE_KEY = 'aren-academy-student-name';
const LEGACY_STUDENT_PROFILES_STORAGE_KEY = 'aren-academy-student-profiles';
const LEGACY_ACTIVE_STUDENT_STORAGE_KEY = 'aren-academy-active-student-id';
const LOGGED_STUDENT_STORAGE_KEY = 'aren_logged_student';
const SAVED_STUDENTS_STORAGE_KEY = 'aren_saved_students';
const EMPTY_PRACTICE_STATS = {
  points: 0,
  attempts: 0,
  correct: 0,
  completedSets: 0
};

const extractStudentLevels = (source = {}) =>
  STUDENT_LEVEL_KEYS.reduce((levels, key) => {
    levels[key] = source?.[key] || source?.levels?.[key] || 'locked';
    return levels;
  }, {});

const normalizePracticeStats = (practice = {}) => ({
  points: Number(practice?.points) || 0,
  attempts: Number(practice?.attempts) || 0,
  correct: Number(practice?.correct) || 0,
  completedSets: Number(practice?.completedSets) || 0
});

const normalizePracticeByLevel = (practiceByLevel = {}) =>
  Object.entries(practiceByLevel || {}).reduce((levels, [levelName, practice]) => {
    const normalizedLevelName = String(levelName || '').trim();
    if (normalizedLevelName) levels[normalizedLevelName] = normalizePracticeStats(practice);
    return levels;
  }, {});

const mergePracticeStats = (currentPractice, nextPractice) => ({
  points: Math.max(Number(currentPractice?.points) || 0, Number(nextPractice?.points) || 0),
  attempts: Math.max(Number(currentPractice?.attempts) || 0, Number(nextPractice?.attempts) || 0),
  correct: Math.max(Number(currentPractice?.correct) || 0, Number(nextPractice?.correct) || 0),
  completedSets: Math.max(Number(currentPractice?.completedSets) || 0, Number(nextPractice?.completedSets) || 0)
});

const mergePracticeByLevel = (currentPracticeByLevel = {}, nextPracticeByLevel = {}) => {
  const mergedPracticeByLevel = normalizePracticeByLevel(currentPracticeByLevel);

  Object.entries(normalizePracticeByLevel(nextPracticeByLevel)).forEach(([levelName, practice]) => {
    mergedPracticeByLevel[levelName] = mergePracticeStats(mergedPracticeByLevel[levelName], practice);
  });

  return mergedPracticeByLevel;
};

const createStudentProfile = (name) => ({
  id: `student-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  name,
  loginName: normalizeLoginName(name),
  source: 'local',
  levels: {},
  practice: EMPTY_PRACTICE_STATS,
  practiceByLevel: {},
  locks: {}
});

const normalizeStudentProfile = (profile) => {
  const levelsSource = profile?.levels || profile?.matrix || profile;

  return {
    id: String(profile?.id || `student-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    name: String(profile?.name || profile?.student_name || '').trim(),
    loginName: normalizeLoginName(profile?.loginName || profile?.login_name || profile?.name || profile?.student_name),
    source: profile?.source || 'csv',
    levels: extractStudentLevels(levelsSource),
    practice: normalizePracticeStats(profile?.practice),
    practiceByLevel: normalizePracticeByLevel(profile?.practiceByLevel || profile?.practice_by_level),
    locks: profile?.locks && typeof profile.locks === 'object' ? profile.locks : {}
  };
};

const toLoggedStudentRecord = (profile) => ({
  student_name: profile.name,
  login_name: profile.loginName,
  levels: extractStudentLevels(profile.levels)
});

const toSavedStudentRecord = (profile) => ({
  id: profile.id,
  ...toLoggedStudentRecord(profile),
  practice: normalizePracticeStats(profile.practice),
  practiceByLevel: normalizePracticeByLevel(profile.practiceByLevel)
});

const dedupeProfiles = (profiles) => {
  const seen = new Set();
  return profiles.filter((profile) => {
    const key = String(profile.loginName || profile.id);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const readSavedStudentProfiles = () => {
  if (typeof window === 'undefined') return [];

  try {
    const rawProfiles = window.localStorage.getItem(SAVED_STUDENTS_STORAGE_KEY);
    const parsedProfiles = rawProfiles ? JSON.parse(rawProfiles) : [];
    if (Array.isArray(parsedProfiles)) {
      const profiles = dedupeProfiles(parsedProfiles.map(normalizeStudentProfile).filter((profile) => profile.name));
      if (profiles.length > 0) return profiles;
    }

    const legacyProfiles = window.localStorage.getItem(LEGACY_STUDENT_PROFILES_STORAGE_KEY);
    const parsedLegacyProfiles = legacyProfiles ? JSON.parse(legacyProfiles) : [];
    if (Array.isArray(parsedLegacyProfiles)) {
      const profiles = dedupeProfiles(parsedLegacyProfiles.map(normalizeStudentProfile).filter((profile) => profile.name));
      if (profiles.length > 0) return profiles;
    }

    const legacyName = window.localStorage.getItem(LEGACY_STUDENT_NAME_STORAGE_KEY)?.trim();
    return legacyName ? [createStudentProfile(legacyName)] : [];
  } catch {
    return [];
  }
};

const saveStudentProfiles = (profiles) => {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(SAVED_STUDENTS_STORAGE_KEY, JSON.stringify(dedupeProfiles(profiles).map(toSavedStudentRecord)));
  } catch {
    // Local storage can be unavailable in some private browser modes.
  }
};

const readLoggedStudent = () => {
  if (typeof window === 'undefined') return '';

  try {
    const rawLoggedStudent = window.localStorage.getItem(LOGGED_STUDENT_STORAGE_KEY);
    if (rawLoggedStudent) return normalizeStudentProfile(JSON.parse(rawLoggedStudent));

    const legacyActiveId = window.localStorage.getItem(LEGACY_ACTIVE_STUDENT_STORAGE_KEY) || '';
    return legacyActiveId ? { id: legacyActiveId } : null;
  } catch {
    return null;
  }
};

const saveLoggedStudentProfile = (profile) => {
  if (typeof window === 'undefined') return;

  try {
    if (profile) window.localStorage.setItem(LOGGED_STUDENT_STORAGE_KEY, JSON.stringify(toLoggedStudentRecord(profile)));
    else window.localStorage.removeItem(LOGGED_STUDENT_STORAGE_KEY);
  } catch {
    // Local storage can be unavailable in some private browser modes.
  }
};

const readInitialStudentData = () => {
  const savedProfiles = readSavedStudentProfiles();
  const loggedStudent = readLoggedStudent();
  const loggedProfile = loggedStudent?.name ? normalizeStudentProfile(loggedStudent) : null;
  const profiles = loggedProfile
    ? dedupeProfiles([...savedProfiles, loggedProfile])
    : savedProfiles;
  const activeProfile = profiles.find((profile) => profile.id === loggedStudent?.id || profile.loginName === loggedStudent?.loginName);
  const activeStudentId = activeProfile?.id || '';
  return { profiles, activeStudentId };
};

const createProfileFromMatrix = (row, typedName, existingProfile) => {
  const loginName = normalizeLoginName(row?.login_name || typedName);

  return {
    id: String(existingProfile?.id || loginName),
    name: row?.student_name || typedName,
    loginName,
    source: 'csv',
    levels: extractStudentLevels(row),
    practice: normalizePracticeStats(existingProfile?.practice),
    practiceByLevel: normalizePracticeByLevel(existingProfile?.practiceByLevel),
    locks: existingProfile?.locks || {}
  };
};

const mergePracticeSummaryIntoProfile = (profile, summary) => {
  if (!summary || Number(summary.completedSets) <= 0) return profile;

  const summaryPractice = {
    points: Number(summary.total_correct) || 0,
    attempts: Number(summary.total_questions) || 0,
    correct: Number(summary.total_correct) || 0,
    completedSets: Number(summary.completedSets) || 0
  };

  return {
    ...profile,
    practice: mergePracticeStats(profile.practice, summaryPractice),
    practiceByLevel: mergePracticeByLevel(profile.practiceByLevel, summary.progressByLevel)
  };
};

const normalizeLevelStatus = (value) => String(value || '').trim().toLowerCase();
const isLevelLocked = (levels, levelKey) => normalizeLevelStatus(levels?.[levelKey]) !== 'unlock';

const useConfetti = () => {
  return useCallback(() => {
    confetti({
      particleCount: 180,
      spread: 78,
      startVelocity: 38,
      origin: { y: 0.62 },
      colors: THEME_COLORS
    });
  }, []);
};

const useFriendlySounds = (isMuted) => {
  const audioContextRef = useRef(null);

  const playSound = useCallback(
    (type) => {
      if (isMuted || typeof window === 'undefined') return;

      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;

      if (!audioContextRef.current) {
        audioContextRef.current = new AudioContext();
      }

      const context = audioContextRef.current;
      const now = context.currentTime;
      const gain = context.createGain();
      const oscillator = context.createOscillator();

      const toneMap = {
        pop: { frequency: 660, duration: 0.08, type: 'triangle' },
        start: { frequency: 523, duration: 0.18, type: 'sine' },
        correct: { frequency: 784, duration: 0.22, type: 'triangle' },
        wrong: { frequency: 180, duration: 0.18, type: 'sawtooth' }
      };

      const tone = toneMap[type] || toneMap.pop;
      oscillator.type = tone.type;
      oscillator.frequency.setValueAtTime(tone.frequency, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + tone.duration);

      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + tone.duration + 0.03);

      if (type === 'correct') {
        const second = context.createOscillator();
        const secondGain = context.createGain();
        second.type = 'triangle';
        second.frequency.setValueAtTime(1046, now + 0.09);
        secondGain.gain.setValueAtTime(0.001, now + 0.09);
        secondGain.gain.exponentialRampToValueAtTime(0.13, now + 0.11);
        secondGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
        second.connect(secondGain);
        secondGain.connect(context.destination);
        second.start(now + 0.09);
        second.stop(now + 0.31);
      }
    },
    [isMuted]
  );

  useEffect(() => {
    return () => {
      audioContextRef.current?.close?.();
    };
  }, []);

  return playSound;
};

const getNumberClass = (digits) => {
  const d = Number.parseInt(digits, 10);
  if (d <= 1) return 'number-display number-display--giant';
  if (d <= 3) return 'number-display number-display--large';
  if (d <= 5) return 'number-display number-display--medium';
  if (d <= 8) return 'number-display number-display--small';
  return 'number-display number-display--tiny';
};

const analyzeStep = (sDigit, nDigit, sign) => {
  if (sign === '+') {
    if (sDigit + nDigit < 10) {
      const currentLower = sDigit % 5;
      const addLower = nDigit % 5;
      if (currentLower + addLower > 4 || (sDigit >= 5 && nDigit >= 5)) return 'small_friend_add';
      return 'simple';
    }

    const friendToSub = 10 - nDigit;
    const earthlyAvailable = sDigit % 5;
    let canRemoveDirectly = false;

    if (friendToSub <= 4) canRemoveDirectly = earthlyAvailable >= friendToSub;
    else if (friendToSub === 5) canRemoveDirectly = sDigit >= 5;
    else canRemoveDirectly = sDigit >= 5 && sDigit % 5 >= friendToSub - 5;

    return canRemoveDirectly ? 'big_friend_add' : 'combination_add';
  }

  if (sDigit - nDigit >= 0) {
    const sLower = sDigit % 5;
    const nLower = nDigit % 5;
    const sUpper = sDigit >= 5 ? 5 : 0;
    const nUpper = nDigit >= 5 ? 5 : 0;
    if (sLower >= nLower && sUpper >= nUpper) return 'simple';
    return 'small_friend_sub';
  }

  const friendToAdd = 10 - nDigit;
  const sLower = sDigit % 5;
  const fLower = friendToAdd % 5;
  const sUpper = sDigit >= 5 ? 5 : 0;
  const fUpper = friendToAdd >= 5 ? 5 : 0;
  const canAddDirectly = sLower + fLower <= 4 && !(sUpper === 5 && fUpper === 5);
  return canAddDirectly ? 'big_friend_sub' : 'combination_sub';
};

const DIGIT_CHOICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const LEVEL2_DIGIT_CHOICES = DIGIT_CHOICES;

const getWorkingDigits = (value, digits) => {
  return value
    .toString()
    .padStart(digits, '0')
    .slice(-digits)
    .split('')
    .map((digit) => Number.parseInt(digit, 10));
};

const canBuildSmallFriendAddition = (currentSum, digits) => {
  return getWorkingDigits(currentSum, digits).some((sDigit) =>
    LEVEL2_DIGIT_CHOICES.some((nDigit) => nDigit > 0 && sDigit + nDigit < 10 && analyzeStep(sDigit, nDigit, '+') === 'small_friend_add')
  );
};

const canBuildRuleType = (currentSum, digits, sign, targetTypes) => {
  return getWorkingDigits(currentSum, digits).some((sDigit, index) =>
    DIGIT_CHOICES.some((nDigit) => {
      if (nDigit === 0 || !targetTypes.includes(analyzeStep(sDigit, nDigit, sign))) return false;

      if (sign === '-') {
        const placeValue = BigInt(10) ** BigInt(digits - index - 1);
        return BigInt(nDigit) * placeValue <= currentSum;
      }

      return true;
    })
  );
};

const canBuildSetupAddition = (currentSum, digits, minResult, maxResult) => {
  return getWorkingDigits(currentSum, digits).some((sDigit) =>
    DIGIT_CHOICES.some((nDigit) => {
      if (nDigit === 0) return false;
      const resultDigit = sDigit + nDigit;
      return analyzeStep(sDigit, nDigit, '+') === 'simple' && resultDigit < 10 && resultDigit >= minResult && resultDigit <= maxResult;
    })
  );
};

const canBuildSetupSubtraction = (currentSum, digits, minResult, maxResult) => {
  return getWorkingDigits(currentSum, digits).some((sDigit, index) =>
    DIGIT_CHOICES.some((nDigit) => {
      if (nDigit === 0 || analyzeStep(sDigit, nDigit, '-') !== 'simple') return false;

      const resultDigit = sDigit - nDigit;
      const placeValue = BigInt(10) ** BigInt(digits - index - 1);
      return resultDigit >= minResult && resultDigit <= maxResult && BigInt(nDigit) * placeValue <= currentSum;
    })
  );
};

const getStarterDigitChoices = (level) => {
  if (level === '2') return [0, 1, 2, 3, 4];
  if (level === '3' || level === '8') return [5, 6, 7, 8];
  if (level === '5' || level === '7') return [5, 6, 7, 8, 9];
  if (level === '6') return [1, 2, 3, 4, 5, 6, 7, 8];
  return DIGIT_CHOICES;
};

const isStarterStep = (isFirstStep, sign, stepTypes) => {
  return isFirstStep && sign === '+' && stepTypes.every((type) => type === 'simple');
};

const isAllowedByLevel = (level, sign, stepTypes, isFirstStep, currentSum = BigInt(0), digits = 1) => {
  const has = (type) => stepTypes.includes(type);
  const only = (...types) => stepTypes.every((type) => types.includes(type));
  const simpleSetup = sign === '+' && only('simple');

  if (isStarterStep(isFirstStep, sign, stepTypes)) return true;

  if (level === '1') return only('simple');

  if (level === '2') {
    if (sign === '+' && simpleSetup && !canBuildSmallFriendAddition(currentSum, digits)) return true;
    if (sign === '+') return only('simple', 'small_friend_add') && has('small_friend_add');
    return only('simple');
  }

  if (level === '3') {
    if (sign === '+' && !canBuildRuleType(currentSum, digits, '-', ['small_friend_sub'])) return only('simple', 'small_friend_add');
    if (sign === '-') return only('simple', 'small_friend_sub') && has('small_friend_sub');
    return only('simple');
  }

  if (level === '4') return only('simple', 'small_friend_add', 'small_friend_sub');

  if (level === '5') {
    if (simpleSetup && !canBuildRuleType(currentSum, digits, '+', ['big_friend_add'])) return true;
    return sign === '+' && only('simple', 'small_friend_add', 'big_friend_add') && has('big_friend_add');
  }

  if (level === '6') {
    if (simpleSetup && !canBuildRuleType(currentSum, digits, '-', ['big_friend_sub'])) return true;
    if (sign === '-' && only('simple') && !canBuildRuleType(currentSum, digits, '-', ['big_friend_sub'])) return true;
    if (sign === '-') return only('simple', 'big_friend_sub') && has('big_friend_sub');
    return only('simple');
  }

  if (level === '7') {
    if (simpleSetup && !canBuildRuleType(currentSum, digits, '+', ['big_friend_add']) && !canBuildRuleType(currentSum, digits, '-', ['big_friend_sub'])) return true;
    return only('simple', 'small_friend_add', 'small_friend_sub', 'big_friend_add', 'big_friend_sub') && (has('big_friend_add') || has('big_friend_sub'));
  }

  if (level === '8') {
    const hasNoCombinationMove = !canBuildRuleType(currentSum, digits, '+', ['combination_add']) && !canBuildRuleType(currentSum, digits, '-', ['combination_sub']);
    if (simpleSetup && hasNoCombinationMove) return true;
    if (sign === '-' && only('simple') && hasNoCombinationMove) return true;
    return has('combination_add') || has('combination_sub');
  }

  if (level === '9') return sign === '+';

  return false;
};

const generateProblemSet = (count, level, digits) => {
  let currentSum = BigInt(0);
  const problemSet = [];
  let totalAttempts = 0;
  let lastNumStr = '';
  const threshold = BigInt(Math.pow(10, digits));

  for (let i = 0; i < count; i += 1) {
    let validStepFound = false;
    let attemptsForThisStep = 0;
    const currentDigits = i === 0 && level === '6' ? digits + 1 : digits;

    while (!validStepFound && attemptsForThisStep < 5000) {
      attemptsForThisStep += 1;
      totalAttempts += 1;
      if (totalAttempts > 500000) break;

      const sumStr = currentSum.toString();
      let nextSign = '+';

      if (i === 0) {
        nextSign = '+';
      } else if (level === '6') {
        const canSetup = canBuildSetupAddition(currentSum, currentDigits, 1, 8);
        const canSubtractWithBigFriend = canBuildRuleType(currentSum, currentDigits, '-', ['big_friend_sub']);

        if ((currentSum < threshold || !canSubtractWithBigFriend) && canSetup) nextSign = '+';
        else nextSign = '-';
      } else if (level === '3') {
        nextSign = canBuildRuleType(currentSum, currentDigits, '-', ['small_friend_sub']) ? '-' : '+';
      } else if (level === '2') {
        nextSign = currentSum === BigInt(0) || canBuildSmallFriendAddition(currentSum, currentDigits) ? '+' : '-';
      } else if (level === '7') {
        const canAddWithBigFriend = canBuildRuleType(currentSum, currentDigits, '+', ['big_friend_add']);
        const canSubtractWithBigFriend = canBuildRuleType(currentSum, currentDigits, '-', ['big_friend_sub']);

        if (canAddWithBigFriend && canSubtractWithBigFriend) nextSign = Math.random() < 0.55 ? '+' : '-';
        else if (canAddWithBigFriend) nextSign = '+';
        else if (canSubtractWithBigFriend) nextSign = '-';
        else nextSign = '+';
      } else if (level === '8') {
        const canAddWithCombination = canBuildRuleType(currentSum, currentDigits, '+', ['combination_add']);
        const canSubtractWithCombination = canBuildRuleType(currentSum, currentDigits, '-', ['combination_sub']);
        const canSetupForAddition = canBuildSetupAddition(currentSum, currentDigits, 5, 8);
        const canSetupForSubtraction = canBuildSetupSubtraction(currentSum, currentDigits, 1, 4);

        if (canAddWithCombination && canSubtractWithCombination) nextSign = Math.random() < 0.55 ? '+' : '-';
        else if (canAddWithCombination) nextSign = '+';
        else if (canSubtractWithCombination) nextSign = '-';
        else if (canSetupForAddition && canSetupForSubtraction) nextSign = Math.random() < 0.5 ? '+' : '-';
        else if (canSetupForAddition) nextSign = '+';
        else if (canSetupForSubtraction) nextSign = '-';
        else nextSign = '+';
      } else if (['5', '9'].includes(level)) {
        nextSign = '+';
      } else {
        nextSign = currentSum >= BigInt(20) ? '-' : Math.random() < 0.45 ? '-' : '+';
      }

      let tempNumStr = '';
      let isAllZero = true;
      const stepTypes = [];

      for (let j = 0; j < currentDigits; j += 1) {
        const sDigitIdx = sumStr.length - currentDigits + j;
        const sDigit = sDigitIdx >= 0 ? Number.parseInt(sumStr[sDigitIdx], 10) : 0;
        let possible = i === 0 && nextSign === '+' ? getStarterDigitChoices(level) : DIGIT_CHOICES;

        if (level === '2') {
          if (nextSign === '+') {
            const startChoices = currentSum === BigInt(0) ? getStarterDigitChoices(level) : LEVEL2_DIGIT_CHOICES;
            possible = startChoices.filter((d) => sDigit + d < 10 && ['simple', 'small_friend_add'].includes(analyzeStep(sDigit, d, '+')));
          } else {
            possible = LEVEL2_DIGIT_CHOICES.filter((d) => analyzeStep(sDigit, d, '-') === 'simple');
            const resetChoices = possible.filter((d) => d === 0 || d === sDigit || (sDigit - d >= 1 && sDigit - d <= 4));
            if (resetChoices.length > 0) possible = resetChoices;
          }
        } else if (level === '6') {
          if (nextSign === '-') {
            possible = possible.filter((d) => {
              const type = analyzeStep(sDigit, d, '-');
              return type === 'big_friend_sub' || type === 'simple';
            });
          } else {
            possible = possible.filter((d) => analyzeStep(sDigit, d, '+') === 'simple' && sDigit + d < 10 && (d === 0 || sDigit + d <= 8));
          }
        } else if (level === '3') {
          if (nextSign === '-') possible = possible.filter((d) => ['simple', 'small_friend_sub'].includes(analyzeStep(sDigit, d, '-')));
          else {
            possible = possible.filter((d) => {
              const type = analyzeStep(sDigit, d, '+');
              return ['simple', 'small_friend_add'].includes(type) && sDigit + d < 10 && (d === 0 || (sDigit + d >= 5 && sDigit + d <= 8));
            });
          }
        } else if (level === '7') {
          if (nextSign === '+') {
            const setupOnly = !canBuildRuleType(currentSum, currentDigits, '+', ['big_friend_add']);
            possible = possible.filter((d) => {
              const type = analyzeStep(sDigit, d, '+');
              if (type === 'combination_add') return false;
              if (!setupOnly) return true;
              return type === 'simple' && sDigit + d < 10 && (d === 0 || (sDigit + d >= 5 && sDigit + d <= 8));
            });
          } else {
            possible = possible.filter((d) => analyzeStep(sDigit, d, '-') !== 'combination_sub');
          }
        } else if (level === '8') {
          if (nextSign === '+') {
            const setupOnly = !canBuildRuleType(currentSum, currentDigits, '+', ['combination_add']);
            possible = possible.filter((d) => {
              const type = analyzeStep(sDigit, d, '+');
              if (!setupOnly) return ['simple', 'small_friend_add', 'big_friend_add', 'combination_add'].includes(type);
              return type === 'simple' && sDigit + d < 10 && (d === 0 || (sDigit + d >= 5 && sDigit + d <= 8));
            });
          } else {
            const setupOnly = !canBuildRuleType(currentSum, currentDigits, '-', ['combination_sub']);
            possible = possible.filter((d) => {
              const type = analyzeStep(sDigit, d, '-');
              if (!setupOnly) return ['simple', 'small_friend_sub', 'big_friend_sub', 'combination_sub'].includes(type);
              return type === 'simple' && (d === 0 || (sDigit - d >= 1 && sDigit - d <= 4));
            });
          }
        } else if (nextSign === '+' && ['5', '7', '8'].includes(level) && !canBuildRuleType(currentSum, currentDigits, '+', level === '8' ? ['combination_add'] : ['big_friend_add'])) {
          possible = possible.filter((d) => analyzeStep(sDigit, d, '+') === 'simple' && sDigit + d < 10 && (d === 0 || (sDigit + d >= 5 && sDigit + d <= 8)));
        } else if (nextSign === '+' && ['2', '3', '4'].includes(level)) {
          possible = possible.filter((d) => sDigit + d < 10);
        }

        if (possible.length === 0) {
          tempNumStr = '';
          break;
        }

        const chosen = possible[Math.floor(Math.random() * possible.length)];
        stepTypes.push(analyzeStep(sDigit, chosen, nextSign));
        if (chosen !== 0) isAllZero = false;
        tempNumStr += chosen.toString();
      }

      if (!tempNumStr || isAllZero || tempNumStr === lastNumStr) continue;

      const tempVal = BigInt(tempNumStr);
      if (nextSign === '-' && tempVal > currentSum) continue;

      const pass = isAllowedByLevel(level, nextSign, stepTypes, i === 0, currentSum, currentDigits);

      if (pass) {
        currentSum = nextSign === '+' ? currentSum + tempVal : currentSum - tempVal;
        problemSet.push({ val: tempNumStr.replace(/^0+/, '') || '0', sign: nextSign });
        lastNumStr = tempNumStr;
        validStepFound = true;
      }
    }

    if (!validStepFound && level === '2' && currentSum > BigInt(0)) {
      const resetDigits = getWorkingDigits(currentSum, currentDigits).map((sDigit) => {
        const possible = LEVEL2_DIGIT_CHOICES.filter((d) => d > 0 && analyzeStep(sDigit, d, '-') === 'simple' && (d === sDigit || (sDigit - d >= 1 && sDigit - d <= 4)));
        return possible.length > 0 ? possible[Math.floor(Math.random() * possible.length)] : 0;
      });
      const resetVal = BigInt(resetDigits.join(''));

      if (resetVal > BigInt(0) && resetVal <= currentSum) {
        currentSum -= resetVal;
        problemSet.push({ val: resetVal.toString(), sign: '-' });
        lastNumStr = resetDigits.join('');
        validStepFound = true;
      }
    }

    if (!validStepFound && ['1', '4'].includes(level) && currentSum > BigInt(0)) {
      const resetVal = currentSum;
      const resetDigits = Math.max(currentDigits, resetVal.toString().length);
      const resetTypes = getWorkingDigits(resetVal, resetDigits).map((digit) => analyzeStep(digit, digit, '-'));

      if (isAllowedByLevel(level, '-', resetTypes, false, currentSum, resetDigits)) {
        currentSum = BigInt(0);
        problemSet.push({ val: resetVal.toString(), sign: '-' });
        lastNumStr = resetVal.toString().padStart(resetDigits, '0').slice(-resetDigits);
        validStepFound = true;
      }
    }

    if (!validStepFound) {
      break;
    }
  }

  return { problemSet, finalSum: currentSum.toString() };
};

const menuFolders = [
  {
    id: 'simple',
    label: 'Isınma',
    icon: Calculator,
    levels: [{ id: '1', label: '1. Basit İşlemler', sub: 'Doğrudan hamleler', levelKey: 'basit_islemler' }]
  },
  {
    id: 'small',
    label: 'Küçük Kardeş',
    icon: Layers,
    levels: [
      { id: '2', label: '2. K. Kardeş Toplama', sub: 'Toplama ve basit çıkarma', levelKey: 'k_kardes_toplama' },
      { id: '3', label: '3. K. Kardeş Çıkarma', sub: 'Çıkarma odaklı', levelKey: 'k_kardes_cikarma' },
      { id: '4', label: '4. K. Kardeş Karışık', sub: 'Basit ve karışık', levelKey: 'k_kardes_karisik' }
    ]
  },
  {
    id: 'big',
    label: 'Büyük Kardeş',
    icon: Hash,
    levels: [
      { id: '5', label: '5. B. Kardeş Toplama', sub: 'Sadece toplama', levelKey: 'b_kardes_toplama' },
      { id: '6', label: '6. B. Kardeş Çıkarma', sub: 'Borç alma pratiği', levelKey: 'b_kardes_cikarma' },
      { id: '7', label: '7. B. Kardeş Karışık', sub: 'Büyük kardeş kuralları', levelKey: 'b_kardes_karisik' }
    ]
  },
  {
    id: 'family',
    label: 'Boncuk Kuralı',
    icon: Plus,
    levels: [
      { id: '8', label: '8. Boncuk Kuralı Karışık', sub: 'Kombinasyon pratiği', levelKey: 'boncuk_kurali_karisik' },
      { id: '9', label: '9. Boncuk Kuralı', sub: 'Tüm kurallar toplama', levelKey: 'boncuk_kurali' }
    ]
  }
];

const levelNames = Object.fromEntries(
  menuFolders.flatMap((folder) => folder.levels.map((level) => [level.id, level.label.replace(/^\d+\.\s*/, '')]))
);
const levelsById = Object.fromEntries(menuFolders.flatMap((folder) => folder.levels.map((level) => [level.id, level])));

const getWeekStart = () => {
  const start = new Date();
  const daysSinceMonday = (start.getDay() + 6) % 7;
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - daysSinceMonday);
  return start;
};

const ADMIN_REPORT_FILTERS = [
  { id: 'this-week', label: 'Bu Hafta' },
  { id: 'last-week', label: 'Geçen Hafta' },
  { id: 'all-time', label: 'Tüm Zamanlar' }
];

const getReportDateRange = (filter) => {
  if (filter === 'all-time') return { start: null, end: null };

  const currentWeekStart = getWeekStart();
  const start = new Date(currentWeekStart);
  const end = new Date(currentWeekStart);

  if (filter === 'last-week') {
    start.setDate(start.getDate() - 7);
  } else {
    end.setDate(end.getDate() + 7);
  }

  return { start, end };
};

const formatPracticeDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Henüz yok';

  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
};

const formatLevelSummary = (level) => (level ? `${level.levelName} (${level.successRate}%)` : 'Henüz yok');

const buildPracticeReports = (sessions = [], filter = 'this-week') => {
  const { start, end } = getReportDateRange(filter);
  const reports = new Map();

  sessions.forEach((session) => {
    const practicedAtValue = session.practiced_at || session.$createdAt;
    const practicedAt = new Date(practicedAtValue);
    if (Number.isNaN(practicedAt.getTime())) return;
    if (start && practicedAt < start) return;
    if (end && practicedAt >= end) return;

    const studentName = String(session.student_name || 'Unknown Student');
    const totalQuestions = Number(session.total_questions) || 0;
    const correctAnswers = Number(session.correct_answers) || 0;
    const savedWrongAnswers = Number(session.wrong_answers);
    const wrongAnswers = Number.isFinite(savedWrongAnswers) ? savedWrongAnswers : Math.max(totalQuestions - correctAnswers, 0);
    const levelName = String(session.level_name || 'Unknown Level');

    const currentReport = reports.get(studentName) || {
      studentName,
      totalQuestions: 0,
      correctAnswers: 0,
      wrongAnswers: 0,
      levels: new Map(),
      lastPracticeDate: null
    };

    currentReport.totalQuestions += totalQuestions;
    currentReport.correctAnswers += correctAnswers;
    currentReport.wrongAnswers += wrongAnswers;

    const currentLevel = currentReport.levels.get(levelName) || {
      levelName,
      totalQuestions: 0,
      correctAnswers: 0,
      wrongAnswers: 0
    };

    currentLevel.totalQuestions += totalQuestions;
    currentLevel.correctAnswers += correctAnswers;
    currentLevel.wrongAnswers += wrongAnswers;
    currentReport.levels.set(levelName, currentLevel);

    if (!currentReport.lastPracticeDate || practicedAt > currentReport.lastPracticeDate) {
      currentReport.lastPracticeDate = practicedAt;
    }

    reports.set(studentName, currentReport);
  });

  return Array.from(reports.values())
    .map((report) => {
      const levelReports = Array.from(report.levels.values())
        .map((level) => ({
          ...level,
          successRate: level.totalQuestions > 0 ? Math.round((level.correctAnswers / level.totalQuestions) * 100) : 0
        }))
        .sort((a, b) => b.totalQuestions - a.totalQuestions || a.levelName.localeCompare(b.levelName, 'tr'));
      const practicedLevels = levelReports.filter((level) => level.totalQuestions > 0);
      const strongestLevel = practicedLevels
        .slice()
        .sort((a, b) => b.successRate - a.successRate || b.totalQuestions - a.totalQuestions || a.levelName.localeCompare(b.levelName, 'tr'))[0];
      const weakestLevel = practicedLevels
        .slice()
        .sort((a, b) => a.successRate - b.successRate || b.totalQuestions - a.totalQuestions || a.levelName.localeCompare(b.levelName, 'tr'))[0];
      const hasSingleLevel = practicedLevels.length === 1;

      return {
        ...report,
        levelReports,
        successRate: report.totalQuestions > 0 ? Math.round((report.correctAnswers / report.totalQuestions) * 100) : 0,
        lastPracticeLabel: formatPracticeDate(report.lastPracticeDate),
        primaryLevelLabel: hasSingleLevel ? 'En çok çalışılan seviye' : 'Güçlü Seviye',
        primaryLevelValue: formatLevelSummary(strongestLevel),
        secondaryLevelLabel: hasSingleLevel ? 'Geliştirilecek alan' : 'Zorlandığı Seviye',
        secondaryLevelValue: formatLevelSummary(weakestLevel)
      };
    })
    .sort((a, b) => (b.lastPracticeDate?.getTime() || 0) - (a.lastPracticeDate?.getTime() || 0));
};

const SOROBAN_PLACE_VALUES = [1000000, 100000, 10000, 1000, 100, 10, 1];
const SOROBAN_RODS = SOROBAN_PLACE_VALUES.length;
const SOROBAN_DIFFICULTIES = {
  easy: { label: 'Kolay', rods: [5, 6], maxTarget: 99 },
  medium: { label: 'Orta', rods: [4, 5, 6], maxTarget: 999 },
  hard: { label: 'Zor', rods: [3, 4, 5, 6], maxTarget: 9999 }
};
const SOROBAN_BEAD_HEIGHT = 26;
const SOROBAN_UPPER_INACTIVE = 2;
const SOROBAN_UPPER_ACTIVE = 45;
const SOROBAN_LOWER_ACTIVE = [82, 108, 134, 160];
const SOROBAN_LOWER_BASE = [144, 170, 196, 222];

const createSorobanState = () =>
  Array.from({ length: SOROBAN_RODS }, () => ({
    upperActive: false,
    lowerActiveCount: 0,
    currentUpperY: SOROBAN_UPPER_INACTIVE,
    currentLowerY: [...SOROBAN_LOWER_BASE]
  }));

const snapSorobanRod = (rod) => ({
  ...rod,
  currentUpperY: rod.upperActive ? SOROBAN_UPPER_ACTIVE : SOROBAN_UPPER_INACTIVE,
  currentLowerY: SOROBAN_LOWER_BASE.map((baseY, index) => (index < rod.lowerActiveCount ? SOROBAN_LOWER_ACTIVE[index] : baseY))
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const getSorobanValue = (rods) =>
  rods.reduce((total, rod, index) => {
    const digit = (rod.upperActive ? 5 : 0) + rod.lowerActiveCount;
    const placeValue = SOROBAN_PLACE_VALUES[index];
    return total + digit * placeValue;
  }, 0);

const createSorobanTarget = (previousTarget, difficulty = 'easy') => {
  const maxValue = SOROBAN_DIFFICULTIES[difficulty]?.maxTarget || SOROBAN_DIFFICULTIES.easy.maxTarget;
  let nextTarget = previousTarget;

  while (nextTarget === previousTarget) {
    nextTarget = Math.floor(Math.random() * maxValue) + 1;
  }

  return nextTarget;
};

function PageBackground({ children }) {
  return (
    <main className="app-shell">
      <div className="math-pattern" aria-hidden="true" />
      {children}
    </main>
  );
}

function MainCard({ children, className = '' }) {
  return (
    <section className={`trainer ${className}`} aria-label="Aren Academy matematik antrenmani">
      {children}
    </section>
  );
}

function PageFooter() {
  return <footer className="page-footer">Aren Academy • Eğitimin yeni yüzü</footer>;
}

function LogoBlock({ className = '' }) {
  return (
    <div className={`logo-block ${className}`}>
      <img src={logo} alt="Aren Academy" />
      <div className="logo-subtitle">
        <span />
        <strong>MENTAL ARİTMETİK</strong>
        <span />
      </div>
    </div>
  );
}

function AppDialog({ dialog, onCancel, onConfirm }) {
  if (!dialog) return null;

  const Icon = dialog.variant === 'danger' ? Trash2 : Lock;

  return (
    <div className="app-dialog-backdrop" role="presentation" onClick={onCancel}>
      <section
        className={`app-dialog app-dialog--${dialog.variant || 'info'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-dialog-title"
        aria-describedby="app-dialog-message"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="app-dialog-icon">
          <Icon size={25} aria-hidden="true" />
        </span>

        <div className="app-dialog-copy">
          <h2 id="app-dialog-title">{dialog.title}</h2>
          <p id="app-dialog-message">{dialog.message}</p>
        </div>

        <div className={`app-dialog-actions ${dialog.cancelLabel ? 'has-cancel' : 'is-single'}`}>
          {dialog.cancelLabel && (
            <button className="app-dialog-button app-dialog-button--secondary" type="button" onClick={onCancel}>
              {dialog.cancelLabel}
            </button>
          )}
          <button className="app-dialog-button app-dialog-button--primary" type="button" onClick={onConfirm}>
            {dialog.confirmLabel || 'Tamam'}
          </button>
        </div>
      </section>
    </div>
  );
}

function AppHeader({ onHome, studentName }) {
  return (
    <header className="trainer-header">
      <div className="brand-lockup">
        <img src={logo} alt="Aren Academy" className="brand-logo" />
        <div className="brand-text">
          <span className="brand-kicker">Matematik Antrenmanı</span>
          <h1>{studentName || 'Öğrenci'}</h1>
        </div>
      </div>

      <SecondaryButton className="header-home-button" onClick={onHome} icon={Home}>
        Ana Menü
      </SecondaryButton>
    </header>
  );
}

function PrimaryButton({ children, icon: Icon, className = '', ...props }) {
  return (
    <button className={`primary-button ${className}`} type="button" {...props}>
      {Icon && <Icon size={20} fill={Icon === Play ? 'currentColor' : 'none'} aria-hidden="true" />}
      {children}
    </button>
  );
}

function SecondaryButton({ children, icon: Icon, className = '', ...props }) {
  return (
    <button className={`secondary-button ${className}`} type="button" {...props}>
      {Icon && <Icon size={18} aria-hidden="true" />}
      {children}
    </button>
  );
}

function StudentCard({ profile, onClick, onDelete }) {
  return (
    <div className="student-card">
      <button className="student-card-main" onClick={onClick} type="button">
        <span className="student-card-icon">
          <UserRound size={22} aria-hidden="true" />
        </span>
        <span className="student-card-copy">
          <strong>{profile.name}</strong>
          <small>{profile.practice?.points || 0} puan</small>
        </span>
        <ChevronRight className="student-card-arrow" size={24} aria-hidden="true" />
      </button>

      <button
        className="student-delete-button"
        onClick={(event) => {
          event.stopPropagation();
          onDelete();
        }}
        type="button"
        aria-label={`${profile.name} öğrencisini sil`}
      >
        <Trash2 size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

function OptionCard({ icon: Icon, title, subtitle, locked, onClick }) {
  return (
    <button className={`option-card ${locked ? 'is-locked' : ''}`} onClick={onClick} disabled={locked} type="button">
      <span className="option-card-icon">
        <Icon size={25} aria-hidden="true" />
      </span>
      <span className="option-card-copy">
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </span>
      {locked ? <Lock className="card-lock-icon" size={22} aria-hidden="true" /> : <ChevronRight className="card-arrow-icon" size={25} aria-hidden="true" />}
    </button>
  );
}

function StatCard({ icon: Icon, value, label }) {
  return (
    <span className="stat-card">
      <Icon size={18} fill={Icon === Star ? 'currentColor' : 'none'} aria-hidden="true" />
      <strong>{value}</strong>
      <small>{label}</small>
    </span>
  );
}

function ModuleCard({ children, className = '' }) {
  return <div className={`module-card ${className}`}>{children}</div>;
}

function StepperControl({ label, value, onDecrease, onIncrease, decreaseDisabled, increaseDisabled, icon: Icon }) {
  return (
    <div className="stepper-card field-card">
      <span className="kid-control-title">
        {Icon && <Icon size={15} aria-hidden="true" />}
        {label}
      </span>
      <div className="digit-simple-stepper" role="group" aria-label={`${label} seçimi`}>
        <button type="button" onClick={onDecrease} disabled={decreaseDisabled} aria-label={`${label} azalt`}>
          <Minus size={22} />
        </button>
        <strong>{value}</strong>
        <button type="button" onClick={onIncrease} disabled={increaseDisabled} aria-label={`${label} artır`}>
          <Plus size={22} />
        </button>
      </div>
    </div>
  );
}

function SegmentedControl({ options, value, onChange, ariaLabel }) {
  return (
    <div className="segmented-control" aria-label={ariaLabel}>
      {options.map((option) => {
        const Icon = option.icon;
        return (
          <button className={value === option.value ? 'is-active' : ''} onClick={() => onChange(option.value)} type="button" key={option.value}>
            {Icon && <Icon size={18} aria-hidden="true" />}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function SorobanSection({ fireConfetti, playSound }) {
  const [difficulty, setDifficulty] = useState('easy');
  const [gameStatus, setGameStatus] = useState('idle');
  const [score, setScore] = useState(0);
  const [targetValue, setTargetValue] = useState(0);
  const [isSuccess, setIsSuccess] = useState(false);
  const [rods, setRods] = useState(() => createSorobanState());
  const [dragTarget, setDragTarget] = useState(null);
  const dragRef = useRef(null);
  const winTimerRef = useRef(null);

  const currentValue = useMemo(() => getSorobanValue(rods), [rods]);
  const difficultyConfig = SOROBAN_DIFFICULTIES[difficulty] || SOROBAN_DIFFICULTIES.easy;
  const displayValue = gameStatus === 'playing' ? targetValue : currentValue;
  const visibleRodIndexes = difficultyConfig.rods;
  const inputEnabled = gameStatus === 'playing' && !isSuccess;

  const resetAbacus = useCallback(() => {
    if (winTimerRef.current) window.clearTimeout(winTimerRef.current);
    setRods(createSorobanState());
    setIsSuccess(false);
  }, []);

  const generateNewTarget = useCallback(() => {
    setTargetValue((currentTarget) => createSorobanTarget(currentTarget, difficulty));
  }, [difficulty]);

  const chooseDifficulty = (nextDifficulty) => {
    setDifficulty(nextDifficulty);
    resetAbacus();
    setGameStatus('idle');
    setTargetValue(0);
    playSound('pop');
  };

  const startGame = () => {
    resetAbacus();
    setGameStatus('playing');
    setTargetValue((currentTarget) => createSorobanTarget(currentTarget, difficulty));
    playSound('pop');
  };

  const startDrag = (event, rodIndex, beadIndex) => {
    if (!inputEnabled) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);

    const rod = rods[rodIndex];
    dragRef.current = {
      rodIndex,
      beadIndex,
      startY: event.clientY,
      initialY: beadIndex === -1 ? rod.currentUpperY : rod.currentLowerY[beadIndex]
    };
    setDragTarget({ rodIndex, beadIndex });
  };

  const handlePointerMove = useCallback((event) => {
    const drag = dragRef.current;
    if (!drag) return;

    const deltaY = event.clientY - drag.startY;

    setRods((currentRods) =>
      currentRods.map((rod, rodIndex) => {
        if (rodIndex !== drag.rodIndex) return rod;

        if (drag.beadIndex === -1) {
          return {
            ...rod,
            currentUpperY: clamp(drag.initialY + deltaY, SOROBAN_UPPER_INACTIVE, SOROBAN_UPPER_ACTIVE)
          };
        }

        const nextLowerY = [...rod.currentLowerY];
        const beadIndex = drag.beadIndex;
        nextLowerY[beadIndex] = clamp(drag.initialY + deltaY, SOROBAN_LOWER_ACTIVE[beadIndex], SOROBAN_LOWER_BASE[beadIndex]);

        for (let index = beadIndex - 1; index >= 0; index -= 1) {
          if (nextLowerY[index] > nextLowerY[index + 1] - SOROBAN_BEAD_HEIGHT) {
            nextLowerY[index] = nextLowerY[index + 1] - SOROBAN_BEAD_HEIGHT;
          }
        }

        for (let index = beadIndex + 1; index < 4; index += 1) {
          if (nextLowerY[index] < nextLowerY[index - 1] + SOROBAN_BEAD_HEIGHT) {
            nextLowerY[index] = nextLowerY[index - 1] + SOROBAN_BEAD_HEIGHT;
          }
        }

        return { ...rod, currentLowerY: nextLowerY };
      })
    );
  }, []);

  const handlePointerUp = useCallback(
    (event) => {
      const drag = dragRef.current;
      if (!drag) return;

      dragRef.current = null;
      setDragTarget(null);

      const deltaY = event.clientY - drag.startY;

      setRods((currentRods) =>
        currentRods.map((rod, rodIndex) => {
          if (rodIndex !== drag.rodIndex) return rod;

          let nextUpperActive = rod.upperActive;
          let nextLowerActiveCount = rod.lowerActiveCount;

          if (Math.abs(deltaY) < 5) {
            if (drag.beadIndex === -1) {
              nextUpperActive = !rod.upperActive;
            } else if (drag.beadIndex < rod.lowerActiveCount) {
              nextLowerActiveCount = drag.beadIndex;
            } else {
              nextLowerActiveCount = drag.beadIndex + 1;
            }
          } else if (drag.beadIndex === -1) {
            const midpoint = (SOROBAN_UPPER_INACTIVE + SOROBAN_UPPER_ACTIVE) / 2;
            nextUpperActive = rod.currentUpperY > midpoint;
          } else {
            nextLowerActiveCount = rod.currentLowerY.filter((yValue, index) => {
              const midpoint = (SOROBAN_LOWER_ACTIVE[index] + SOROBAN_LOWER_BASE[index]) / 2;
              return yValue < midpoint;
            }).length;
          }

          return snapSorobanRod({
            ...rod,
            upperActive: nextUpperActive,
            lowerActiveCount: nextLowerActiveCount
          });
        })
      );

      playSound('pop');
    },
    [playSound]
  );

  useEffect(() => {
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [handlePointerMove, handlePointerUp]);

  useEffect(() => {
    return () => {
      if (winTimerRef.current) window.clearTimeout(winTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (gameStatus !== 'playing' || isSuccess || targetValue === 0 || currentValue !== targetValue) return;

    setIsSuccess(true);
    setScore((currentScore) => currentScore + 10);
    playSound('correct');
    fireConfetti();

    winTimerRef.current = window.setTimeout(() => {
      setRods(createSorobanState());
      setIsSuccess(false);
      generateNewTarget();
    }, 1800);
  }, [currentValue, fireConfetti, gameStatus, generateNewTarget, isSuccess, playSound, targetValue]);

  return (
    <div className="soroban-view">
      <div className="soroban-topbar">
        <div className="soroban-score" aria-label={`Puan ${score}`}>
          <Star size={20} fill="currentColor" />
          <strong>{score}</strong>
        </div>

        <SegmentedControl
          ariaLabel="Soroban zorluk"
          value={difficulty}
          onChange={chooseDifficulty}
          options={[
            { value: 'easy', label: SOROBAN_DIFFICULTIES.easy.label, icon: Sparkles },
            { value: 'medium', label: SOROBAN_DIFFICULTIES.medium.label, icon: Target },
            { value: 'hard', label: SOROBAN_DIFFICULTIES.hard.label, icon: Trophy }
          ]}
        />

      </div>

      <div className="soroban-target-row" aria-label="Soroban oyun kontrolleri">
        <button className="soroban-play-button soroban-side-action" onClick={startGame} type="button">
          <Play size={24} fill="currentColor" />
          Başlat
        </button>

        <div className="soroban-target">
          <span>
            {gameStatus === 'idle' ? (
              <>
                Başlat ile
                <br />
                oyuna başla
              </>
            ) : isSuccess ? (
              'Harika iş!'
            ) : (
              'Şu sayıyı göster'
            )}
          </span>
          <strong className={isSuccess ? 'is-success' : ''}>{displayValue.toLocaleString('tr-TR')}</strong>
        </div>

        <button className="soroban-reset-button soroban-side-action" onClick={resetAbacus} type="button">
          <RefreshCw size={24} />
          Sıfırla
        </button>
      </div>

      <div className="soroban-stage" aria-label={`${difficultyConfig.label} soroban abaküs`}>
        <div className={`soroban-frame soroban-frame--${difficulty}`}>
          <div className="soroban-beam" aria-hidden="true" />
          {visibleRodIndexes.map((rodIndex) => {
            const rod = rods[rodIndex];
            const placeValue = SOROBAN_PLACE_VALUES[rodIndex];

            return (
            <div
              className={`soroban-rod ${dragTarget?.rodIndex === rodIndex ? 'is-dragging' : ''}`}
              key={rodIndex}
            >
              <button
                className={`soroban-bead soroban-bead--upper ${rod.upperActive ? 'is-active' : ''}`}
                style={{ top: `${rod.currentUpperY}px` }}
                onPointerDown={(event) => startDrag(event, rodIndex, -1)}
                aria-label={`${placeValue} basamaginda beslik boncuk`}
                disabled={!inputEnabled}
                type="button"
              />

              {rod.currentLowerY.map((top, beadIndex) => (
                <button
                  className={`soroban-bead soroban-bead--lower ${beadIndex < rod.lowerActiveCount ? 'is-active' : ''}`}
                  style={{ top: `${top}px` }}
                  onPointerDown={(event) => startDrag(event, rodIndex, beadIndex)}
                  aria-label={`${placeValue} basamaginda birlik boncuk ${beadIndex + 1}`}
                  disabled={!inputEnabled}
                  key={beadIndex}
                  type="button"
                />
              ))}

              <span className="soroban-place-dot" aria-hidden="true" />
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const fireConfetti = useConfetti();
  const initialStudentDataRef = useRef(readInitialStudentData());
  const [studentProfiles, setStudentProfiles] = useState(initialStudentDataRef.current.profiles);
  const [activeStudentId, setActiveStudentId] = useState(initialStudentDataRef.current.activeStudentId);
  const [nameDraft, setNameDraft] = useState('');
  const [section, setSection] = useState(
    initialStudentDataRef.current.activeStudentId ? 'dashboard' : initialStudentDataRef.current.profiles.length > 0 ? 'profiles' : 'login'
  );
  const [view, setView] = useState('setup');
  const [expandedCategory, setExpandedCategory] = useState('simple');
  const [settings, setSettings] = useState({
    level: '1',
    count: '10',
    speed: '1',
    digits: 1
  });

  const [numbers, setNumbers] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [userAnswer, setUserAnswer] = useState('');
  const [correctAnswer, setCorrectAnswer] = useState('');
  const [wasCorrect, setWasCorrect] = useState(false);
  const [activePracticeCount, setActivePracticeCount] = useState(0);
  const [practiceReward, setPracticeReward] = useState(null);
  const [loginError, setLoginError] = useState('');
  const [loginStatus, setLoginStatus] = useState('idle');
  const [appDialog, setAppDialog] = useState(null);
  const [adminSessions, setAdminSessions] = useState([]);
  const [adminStatus, setAdminStatus] = useState('idle');
  const [adminReportFilter, setAdminReportFilter] = useState('this-week');

  const playSound = useFriendlySounds(false);
  const timeoutRef = useRef(null);
  const intervalRef = useRef(null);
  const csvRefreshRef = useRef(null);

  const progress = numbers.length > 0 ? Math.max(0, ((currentIndex + 1) / numbers.length) * 100) : 0;
  const activeStudent = useMemo(() => studentProfiles.find((profile) => profile.id === activeStudentId) || null, [activeStudentId, studentProfiles]);
  const studentName = activeStudent?.name || 'Öğrenci';
  const studentLevels = activeStudent?.levels || {};
  const isSorobanLocked = false;
  const isPracticeLocked = false;

  const selectedLevel = useMemo(() => {
    return levelNames[settings.level] || 'Basit İşlemler';
  }, [settings.level]);
  const selectedLevelDefinition = levelsById[settings.level] || levelsById['1'];
  const selectedLevelLocked = selectedLevelDefinition ? isLevelLocked(studentLevels, selectedLevelDefinition.levelKey) : false;
  const practiceStats = normalizePracticeStats(activeStudent?.practiceByLevel?.[selectedLevel]);
  const adminPracticeReports = useMemo(() => buildPracticeReports(adminSessions, adminReportFilter), [adminReportFilter, adminSessions]);

  const clearTimers = useCallback(() => {
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    if (intervalRef.current) window.clearInterval(intervalRef.current);
    timeoutRef.current = null;
    intervalRef.current = null;
  }, []);

  const loadAdminPracticeSessions = useCallback(async () => {
    setAdminStatus('loading');
    const sessions = await listPracticeSessions();
    if (sessions) setAdminSessions(sessions);
    setAdminStatus(sessions ? 'ready' : 'error');
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  useEffect(() => {
    if (initialStudentDataRef.current.profiles.length > 0) {
      saveStudentProfiles(initialStudentDataRef.current.profiles);
    }
  }, []);

  useEffect(() => {
    if (section === 'admin') {
      void loadAdminPracticeSessions();
    }
  }, [loadAdminPracticeSessions, section]);

  const syncProfilesWithStudentRows = useCallback(
    (students = []) => {
      if (!Array.isArray(students) || students.length === 0) return;

      const studentsByLoginName = new Map(students.map((student) => [normalizeLoginName(student.login_name), student]));

      setStudentProfiles((currentProfiles) => {
        let didChange = false;
        let refreshedActiveProfile = null;

        const nextProfiles = currentProfiles.map((profile) => {
          const row = studentsByLoginName.get(profile.loginName);
          if (!row) return profile;

          const refreshedProfile = {
            ...createProfileFromMatrix(row, profile.name, profile),
            id: profile.id
          };

          if (
            refreshedProfile.name !== profile.name ||
            JSON.stringify(refreshedProfile.levels) !== JSON.stringify(profile.levels)
          ) {
            didChange = true;
          }

          if (profile.id === activeStudentId) {
            refreshedActiveProfile = refreshedProfile;
          }

          return refreshedProfile;
        });

        if (!didChange) return currentProfiles;

        const dedupedProfiles = dedupeProfiles(nextProfiles);
        saveStudentProfiles(dedupedProfiles);
        if (refreshedActiveProfile) saveLoggedStudentProfile(refreshedActiveProfile);
        return dedupedProfiles;
      });
    },
    [activeStudentId]
  );

  const refreshStudentCsvData = useCallback(() => {
    if (csvRefreshRef.current) return csvRefreshRef.current;

    csvRefreshRef.current = loadStudentData({ preferFresh: true })
      .then((data) => {
        syncProfilesWithStudentRows(data.students);
        return data;
      })
      .catch(() => null)
      .finally(() => {
        csvRefreshRef.current = null;
      });

    return csvRefreshRef.current;
  }, [syncProfilesWithStudentRows]);

  useEffect(() => {
    refreshStudentCsvData();

    const handleOnline = () => refreshStudentCsvData();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshStudentCsvData();
    };
    const refreshInterval = window.setInterval(refreshStudentCsvData, 60000);

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(refreshInterval);
    };
  }, [refreshStudentCsvData]);

  const updateSetting = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const updateCountByStep = (direction) => {
    const currentCount = Number.parseInt(settings.count, 10) || 10;
    updateSetting('count', String(clamp(currentCount + direction, 1, 20)));
    playSound('pop');
  };

  const updateSpeedByStep = (direction) => {
    const currentSpeed = Number.parseInt(settings.speed, 10) || 1;
    updateSetting('speed', String(clamp(currentSpeed + direction, 1, 15)));
    playSound('pop');
  };

  const activateStudentProfile = (profile) => {
    setActiveStudentId(profile.id);
    saveLoggedStudentProfile(profile);
    setNameDraft('');
    setLoginError('');
    setSection('dashboard');
    playSound('start');
  };

  const enterStudentProfile = async (profileId) => {
    const profile = studentProfiles.find((studentProfile) => studentProfile.id === profileId);
    if (!profile) return;

    setLoginStatus('loading');

    try {
      const matrixResult = await findStudentByLoginName(profile.loginName || profile.name);

      if (!matrixResult.row) {
        setAppDialog({
          variant: 'locked',
          title: 'Öğrenci Bulunamadı',
          message: 'Öğrenci bulunamadı. Lütfen adınızı kontrol edin.',
          confirmLabel: 'Tamam'
        });
        return;
      }

      const refreshedProfile = {
        ...createProfileFromMatrix(matrixResult.row, profile.name, profile),
        id: profile.id
      };
      const practiceSummary = await getStudentPracticeSummary(refreshedProfile.name);
      const refreshedProfileWithProgress = mergePracticeSummaryIntoProfile(refreshedProfile, practiceSummary);
      const nextProfiles = dedupeProfiles(
        studentProfiles.map((studentProfile) => (studentProfile.id === profileId ? refreshedProfileWithProgress : studentProfile))
      );

      setStudentProfiles(nextProfiles);
      saveStudentProfiles(nextProfiles);
      activateStudentProfile(refreshedProfileWithProgress);
    } catch {
      const practiceSummary = await getStudentPracticeSummary(profile.name);
      const profileWithProgress = mergePracticeSummaryIntoProfile(profile, practiceSummary);
      const nextProfiles = dedupeProfiles(
        studentProfiles.map((studentProfile) => (studentProfile.id === profileId ? profileWithProgress : studentProfile))
      );

      setStudentProfiles(nextProfiles);
      saveStudentProfiles(nextProfiles);
      activateStudentProfile(profileWithProgress);
    } finally {
      setLoginStatus('idle');
    }
  };

  const deleteStudentProfile = (profileId) => {
    const nextProfiles = studentProfiles.filter((profile) => profile.id !== profileId);
    setStudentProfiles(nextProfiles);
    saveStudentProfiles(nextProfiles);

    if (activeStudentId === profileId || !nextProfiles.some((profile) => profile.id === activeStudentId)) {
      setActiveStudentId('');
      saveLoggedStudentProfile(null);
    }

    if (nextProfiles.length === 0) {
      setNameDraft('');
      setLoginError('');
      setSection('login');
    }

    playSound('pop');
  };

  const handleDeleteStudent = (profileId) => {
    setAppDialog({
      variant: 'danger',
      title: 'Öğrenciyi Sil',
      message: 'Bu öğrenciyi silmek istediğinizden emin misiniz?',
      confirmLabel: 'Sil',
      cancelLabel: 'Vazgeç',
      onConfirm: () => deleteStudentProfile(profileId)
    });
  };

  const showLockedLevelDialog = () => {
    setAppDialog({
      variant: 'locked',
      title: 'Seviye Kilitli',
      message: 'Bu seviye henüz kilitli.',
      confirmLabel: 'Tamam'
    });
  };

  const closeAppDialog = () => setAppDialog(null);

  const confirmAppDialog = () => {
    const onConfirm = appDialog?.onConfirm;
    setAppDialog(null);
    onConfirm?.();
  };

  const handleStudentSubmit = async (event) => {
    event.preventDefault();
    if (nameDraft === 'admin47') {
      clearTimers();
      saveLoggedStudentProfile(null);
      setActiveStudentId('');
      setNameDraft('');
      setLoginError('');
      setSection('admin');
      playSound('pop');
      return;
    }

    const nextName = nameDraft.trim();
    if (!nextName) return;

    setLoginError('');
    setLoginStatus('loading');

    try {
      const matrixResult = await findStudentByLoginName(nextName);
      const existingProfile = studentProfiles.find(
        (profile) => profile.loginName === matrixResult.loginName || profile.name.toLowerCase() === matrixResult.loginName
      );

      if (!matrixResult.row) {
        setLoginError('Öğrenci bulunamadı. Lütfen adınızı kontrol edin.');
        return;
      }

      const nextProfile = createProfileFromMatrix(matrixResult.row, nextName, existingProfile);
      const practiceSummary = await getStudentPracticeSummary(nextProfile.name);
      const nextProfileWithProgress = mergePracticeSummaryIntoProfile(nextProfile, practiceSummary);
      const nextProfiles = dedupeProfiles(
        existingProfile
          ? studentProfiles.map((profile) => (profile.id === existingProfile.id || profile.loginName === nextProfileWithProgress.loginName ? { ...nextProfileWithProgress, id: existingProfile.id } : profile))
          : [...studentProfiles, nextProfileWithProgress]
      );

      setStudentProfiles(nextProfiles);
      saveStudentProfiles(nextProfiles);
      saveLoggedStudentProfile(null);
      setActiveStudentId('');
      setNameDraft('');
      setSection('profiles');
      playSound('pop');
    } catch (error) {
      setLoginError(getStudentDataErrorMessage(error));
    } finally {
      setLoginStatus('idle');
    }
  };

  const updateActiveStudentPracticeStats = (rewardPoints, isCorrect) => {
    if (!activeStudentId) return;

    setStudentProfiles((currentProfiles) => {
      const nextProfiles = currentProfiles.map((profile) => {
        if (profile.id !== activeStudentId) return profile;

        const currentStats = normalizePracticeStats(profile.practice);
        const currentLevelStats = normalizePracticeStats(profile.practiceByLevel?.[selectedLevel]);
        const nextLevelStats = {
          points: currentLevelStats.points + rewardPoints,
          attempts: currentLevelStats.attempts + 1,
          correct: currentLevelStats.correct + (isCorrect ? 1 : 0),
          completedSets: currentLevelStats.completedSets + 1
        };

        return {
          ...profile,
          practice: {
            points: currentStats.points + rewardPoints,
            attempts: currentStats.attempts + 1,
            correct: currentStats.correct + (isCorrect ? 1 : 0),
            completedSets: currentStats.completedSets + 1
          },
          practiceByLevel: {
            ...normalizePracticeByLevel(profile.practiceByLevel),
            [selectedLevel]: nextLevelStats
          }
        };
      });

      saveStudentProfiles(nextProfiles);
      const updatedActiveProfile = nextProfiles.find((profile) => profile.id === activeStudentId);
      if (updatedActiveProfile) saveLoggedStudentProfile(updatedActiveProfile);
      return nextProfiles;
    });
  };

  const handleStart = () => {
    clearTimers();

    if (selectedLevelLocked) {
      showLockedLevelDialog();
      return;
    }

    const count = Number.parseInt(settings.count, 10) || 10;
    const safeCount = Math.min(Math.max(count, 1), 50);
    const safeDigits = Math.min(Math.max(Number.parseInt(settings.digits, 10) || 1, 1), 13);
    const speed = Number.parseInt(settings.speed, 10) || 1;
    const safeSpeed = Math.min(Math.max(speed, 1), 15);

    setUserAnswer('');
    setWasCorrect(false);
    setActivePracticeCount(safeCount);
    setPracticeReward(null);

    try {
      const { problemSet, finalSum } = generateProblemSet(safeCount, settings.level, safeDigits);
      setNumbers(problemSet);
      setCorrectAnswer(finalSum);
      playSound('start');
      setView('playing');
      setCurrentIndex(-1);

      timeoutRef.current = window.setTimeout(() => {
        let idx = 0;
        intervalRef.current = window.setInterval(() => {
          if (idx < problemSet.length) {
            setCurrentIndex(idx);
            playSound('pop');
            idx += 1;
          } else {
            window.clearInterval(intervalRef.current);
            intervalRef.current = null;
            timeoutRef.current = window.setTimeout(() => {
              setView('input');
              setCurrentIndex(-1);
            }, safeSpeed * 1000);
          }
        }, safeSpeed * 1000);
      }, 900);
    } catch (error) {
      console.error(error);
      resetGame();
    }
  };

  const checkAnswer = (event) => {
    event.preventDefault();
    if (userAnswer.trim() === '') return;

    let isCorrect = false;
    try {
      isCorrect = BigInt(userAnswer) === BigInt(correctAnswer);
    } catch {
      isCorrect = userAnswer === correctAnswer;
    }

    setWasCorrect(isCorrect);
    const rewardPoints = isCorrect ? activePracticeCount || Number.parseInt(settings.count, 10) || 0 : 0;
    const totalQuestions = (Number(practiceStats.attempts) || 0) + 1;
    const correctAnswers = (Number(practiceStats.correct) || 0) + (isCorrect ? 1 : 0);
    const wrongAnswers = totalQuestions - correctAnswers;
    const successRate = totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 100) : 0;
    updateActiveStudentPracticeStats(rewardPoints, isCorrect);
    setPracticeReward(isCorrect && rewardPoints > 0 ? { points: rewardPoints } : null);

    if (isCorrect) {
      playSound('correct');
      fireConfetti();
    } else {
      playSound('wrong');
    }

    void savePracticeSession({
      student_name: activeStudent?.name || 'Unknown Student',
      level_name: selectedLevel || 'Unknown Level',
      total_questions: totalQuestions,
      correct_answers: correctAnswers,
      wrong_answers: wrongAnswers,
      success_rate: successRate,
      time_spent: 0,
      practiced_at: new Date().toISOString()
    });

    setView('result');
  };

  const resetGame = ({ keepReward = false } = {}) => {
    clearTimers();
    setView('setup');
    setUserAnswer('');
    setNumbers([]);
    setCurrentIndex(-1);
    setWasCorrect(false);
    setActivePracticeCount(0);
    if (!keepReward) setPracticeReward(null);
  };

  const goToPracticeDashboard = () => {
    resetGame();
    setSection('practice');
    playSound('pop');
  };

  const handleLogout = () => {
    resetGame();
    saveLoggedStudentProfile(null);
    setActiveStudentId('');
    setNameDraft('');
    setLoginError('');
    setSection(studentProfiles.length > 0 ? 'profiles' : 'login');
    playSound('pop');
  };

  const handleSectionChange = (nextSection) => {
    if (nextSection === section) return;

    clearTimers();
    setSection(nextSection);
    setPracticeReward(null);
    playSound('pop');

    if (nextSection !== 'practice') {
      setView('setup');
      setUserAnswer('');
      setNumbers([]);
      setCurrentIndex(-1);
      setWasCorrect(false);
    }
  };

  const trainerClassName =
    section === 'login'
      ? 'trainer--entry trainer--login'
      : section === 'profiles'
        ? 'trainer--entry trainer--profiles'
        : section === 'dashboard'
          ? 'trainer--entry trainer--dashboard'
          : section === 'admin'
            ? 'trainer--admin'
            : '';

  return (
    <PageBackground>
      <MainCard className={trainerClassName}>
        {section !== 'login' && section !== 'profiles' && section !== 'dashboard' && section !== 'admin' && <AppHeader onHome={() => handleSectionChange('dashboard')} studentName={studentName} />}

        <div className="trainer-body">
          {section === 'login' ? (
            <form className="login-view" onSubmit={handleStudentSubmit}>
              <div className="login-panel">
                <LogoBlock />
                <h1>Öğrenci Paneli</h1>

                <div className="new-student-area">
                  <label className="sr-only" htmlFor="student-name">
                    Öğrenci adı
                  </label>
                  <div className="student-name-field">
                    <UserRound size={22} aria-hidden="true" />
                    <input
                      id="student-name"
                      value={nameDraft}
                      onChange={(event) => {
                        setNameDraft(event.target.value);
                        setLoginError('');
                      }}
                      placeholder="Öğrenci adı"
                      autoComplete="name"
                      autoFocus
                    />
                  </div>
                  {loginError && <p className="login-error">{loginError}</p>}
                </div>

                <PrimaryButton className="login-submit-button" type="submit" disabled={loginStatus === 'loading'}>
                  {loginStatus === 'loading' ? 'KONTROL EDİLİYOR' : 'GİRİŞ YAP'}
                </PrimaryButton>
              </div>
            </form>
          ) : section === 'profiles' ? (
            <div className="profiles-view">
              <div className="profiles-panel">
                <LogoBlock />
                <h1>{studentProfiles.length > 1 ? 'Kayıtlı Öğrenciler' : 'Kayıtlı Öğrenci'}</h1>

                <div className="student-profile-list">
                  {studentProfiles.map((profile) => (
                    <StudentCard
                      profile={profile}
                      onClick={() => enterStudentProfile(profile.id)}
                      onDelete={() => handleDeleteStudent(profile.id)}
                      key={profile.id}
                    />
                  ))}
                </div>

                <SecondaryButton
                  className="add-student-button"
                  onClick={() => {
                    setNameDraft('');
                    setLoginError('');
                    setSection('login');
                  }}
                  icon={UserPlus}
                >
                  Yeni Öğrenci Ekle
                </SecondaryButton>
              </div>
            </div>
          ) : section === 'dashboard' ? (
            <div className="dashboard-view">
              <button className="dashboard-logout-button" onClick={handleLogout} type="button">
                <LogOut size={18} />
                Çıkış
              </button>

              <div className="dashboard-hero">
                <LogoBlock />
                <h2>Merhaba, {studentName}</h2>
                <p>Bugün hangi çalışmayı seçmek istersin?</p>
              </div>

              <div className="dashboard-choice-grid" aria-label="Çalışma seçimi">
                <OptionCard icon={Calculator} title="Soroban" subtitle="Boncuklarla sayı gösterme" locked={isSorobanLocked} onClick={() => !isSorobanLocked && handleSectionChange('abacus')} />
                <OptionCard icon={BookOpen} title="Antrenman" subtitle="Mental aritmetik çalışması" locked={isPracticeLocked} onClick={() => !isPracticeLocked && handleSectionChange('practice')} />
              </div>
            </div>
          ) : section === 'admin' ? (
            <div className="admin-view">
              <div className="admin-header">
                <div className="admin-heading">
                  <span className="brand-kicker">Admin Paneli</span>
                  <h2>Çalışma Raporu</h2>
                  <p>Appwrite practice_sessions kayıtları</p>
                </div>

                <div className="admin-actions">
                  <button className="admin-refresh-button" onClick={loadAdminPracticeSessions} disabled={adminStatus === 'loading'} type="button">
                    <RefreshCw size={18} />
                    {adminStatus === 'loading' ? 'Yükleniyor' : 'Yenile'}
                  </button>
                  <button className="dashboard-logout-button admin-logout-button" onClick={handleLogout} type="button">
                    <LogOut size={18} />
                    Çıkış
                  </button>
                </div>
              </div>

              <div className="admin-filter-bar" aria-label="Rapor dönemi">
                {ADMIN_REPORT_FILTERS.map((filter) => (
                  <button
                    className={adminReportFilter === filter.id ? 'is-selected' : ''}
                    key={filter.id}
                    onClick={() => setAdminReportFilter(filter.id)}
                    type="button"
                    aria-pressed={adminReportFilter === filter.id}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>

              {adminStatus === 'error' ? (
                <div className="admin-empty-card" role="status">
                  Rapor yüklenemedi. Appwrite izinlerini kontrol edin.
                </div>
              ) : adminStatus === 'loading' && adminSessions.length === 0 ? (
                <div className="admin-empty-card" role="status">
                  Rapor yükleniyor...
                </div>
              ) : adminPracticeReports.length > 0 ? (
                <div className="admin-report-list" aria-label="Öğrenci raporu">
                  {adminPracticeReports.map((report) => (
                    <article className="admin-report-card" key={report.studentName}>
                      <div className="admin-report-topline">
                        <div>
                          <span>Öğrenci</span>
                          <h3>{report.studentName}</h3>
                        </div>
                        <div className="admin-success-rate">
                          <span>Başarı</span>
                          <strong>{report.successRate}%</strong>
                        </div>
                      </div>

                      <div className="admin-report-stats">
                        <span>
                          <strong>{report.totalQuestions}</strong>
                          <small>Toplam Soru</small>
                        </span>
                        <span>
                          <strong>{report.correctAnswers}</strong>
                          <small>Doğru</small>
                        </span>
                        <span>
                          <strong>{report.wrongAnswers}</strong>
                          <small>Yanlış</small>
                        </span>
                      </div>

                      <div className="admin-level-insights">
                        <p>
                          <strong>{report.primaryLevelLabel}</strong>
                          <span>{report.primaryLevelValue}</span>
                        </p>
                        <p>
                          <strong>{report.secondaryLevelLabel}</strong>
                          <span>{report.secondaryLevelValue}</span>
                        </p>
                      </div>

                      <div className="admin-level-list" aria-label={`${report.studentName} seviye takibi`}>
                        {report.levelReports.map((level) => (
                          <div className="admin-level-row" key={level.levelName}>
                            <div className="admin-level-name">
                              <strong>{level.levelName}</strong>
                              <span>{level.successRate}% başarı</span>
                            </div>
                            <div className="admin-level-stats">
                              <span>
                                <strong>{level.totalQuestions}</strong>
                                <small>Soru</small>
                              </span>
                              <span>
                                <strong>{level.correctAnswers}</strong>
                                <small>Doğru</small>
                              </span>
                              <span>
                                <strong>{level.wrongAnswers}</strong>
                                <small>Yanlış</small>
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="admin-report-meta">
                        <p>
                          <strong>Son çalışma</strong>
                          <span>{report.lastPracticeLabel}</span>
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="admin-empty-card" role="status">
                  Bu dönem için henüz çalışma kaydı yok.
                </div>
              )}
            </div>
          ) : section === 'practice' ? (
            <>
              {view === 'setup' && (
                <div className="setup-view">
              {practiceReward && (
                <div className="practice-reward-toast" role="status">
                  <Trophy size={24} />
                  <div>
                    <strong>Tebrikler!</strong>
                    <span>{practiceReward.points} puan kazandın.</span>
                  </div>
                  <button onClick={() => setPracticeReward(null)} type="button">
                    Tamam
                  </button>
                </div>
              )}

              <div className="welcome-strip">
                <div>
                  <p>Bugünkü Görev</p>
                  <strong>{selectedLevel}</strong>
                </div>
                <div className="practice-stats-row" aria-label="Antrenman puan durumu">
                  <StatCard icon={Star} value={practiceStats.points} label="Puan" />
                  <StatCard icon={Target} value={practiceStats.completedSets} label="Set" />
                  <StatCard icon={BadgeCheck} value={`${practiceStats.correct}/${practiceStats.attempts}`} label="Doğru" />
                </div>
              </div>

              <div className="section-title">
                <Settings size={17} aria-hidden="true" />
                <span>Eğitim Modülleri</span>
              </div>

              <div className="module-list">
                {menuFolders.map((folder) => {
                  const Icon = folder.icon;
                  const isExpanded = expandedCategory === folder.id;

                  return (
                    <ModuleCard className="module-group" key={folder.id}>
                      <button
                        className={`module-folder ${isExpanded ? 'is-expanded' : ''}`}
                        onClick={() => setExpandedCategory(isExpanded ? null : folder.id)}
                        type="button"
                      >
                        <span className="folder-label">
                          <Icon size={19} />
                          {folder.label}
                        </span>
                        {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                      </button>

                      {isExpanded && (
                        <div className="level-list">
                          {folder.levels.map((level) => {
                            const levelLocked = isLevelLocked(studentLevels, level.levelKey);

                            return (
                              <button
                                key={level.id}
                                type="button"
                                onClick={() => {
                                  if (levelLocked) {
                                    showLockedLevelDialog();
                                    return;
                                  }
                                  updateSetting('level', level.id);
                                  playSound('pop');
                                }}
                                aria-disabled={levelLocked}
                                className={`level-button ${settings.level === level.id ? 'is-selected' : ''} ${levelLocked ? 'is-locked' : ''}`}
                              >
                                <span>{level.label}</span>
                                <small>
                                  {level.sub}
                                  {levelLocked ? ' (kilitli)' : ''}
                                </small>
                                {levelLocked && <Lock size={16} />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </ModuleCard>
                  );
                })}
              </div>

              <div className="practice-controls">
                <div className="settings-grid">
                  <StepperControl
                    label="Kaç Sayı?"
                    value={settings.count}
                    onDecrease={() => updateCountByStep(-1)}
                    onIncrease={() => updateCountByStep(1)}
                    decreaseDisabled={Number.parseInt(settings.count, 10) <= 1}
                    increaseDisabled={Number.parseInt(settings.count, 10) >= 20}
                  />

                  <StepperControl
                    label="Hız"
                    value={settings.speed}
                    onDecrease={() => updateSpeedByStep(-1)}
                    onIncrease={() => updateSpeedByStep(1)}
                    decreaseDisabled={Number.parseInt(settings.speed, 10) <= 1}
                    increaseDisabled={Number.parseInt(settings.speed, 10) >= 15}
                  />
                </div>

                <StepperControl
                  label="Basamak"
                  value={settings.digits}
                  icon={Hash}
                  onDecrease={() => {
                    updateSetting('digits', clamp(settings.digits - 1, 1, 13));
                    playSound('pop');
                  }}
                  onIncrease={() => {
                    updateSetting('digits', clamp(settings.digits + 1, 1, 13));
                    playSound('pop');
                  }}
                  decreaseDisabled={settings.digits === 1}
                  increaseDisabled={settings.digits === 13}
                />
              </div>

              <PrimaryButton className="practice-start-button" onClick={handleStart} icon={Play}>
                ANTRENMANI BAŞLAT
              </PrimaryButton>
                </div>
              )}

              {view === 'playing' && (
                <div className="playing-view">
              <div className="playing-topbar">
                <div className="practice-badge">
                  <BadgeCheck size={18} />
                  {selectedLevel}
                </div>
                <div className="practice-live-score" aria-label={`${practiceStats.points} puan`}>
                  <Star size={18} fill="currentColor" />
                  <strong>{practiceStats.points}</strong>
                  <span>Puan</span>
                </div>
                <button className="playing-dashboard-button" onClick={goToPracticeDashboard} type="button">
                  <Home size={18} />
                  Ayarlara Dön
                </button>
              </div>

              <div className="number-stage" aria-live="polite">
                {currentIndex === -1 ? (
                  <div className="ready-message">
                    <Sparkles size={34} />
                    <span>Hazırlan</span>
                  </div>
                ) : (
                  <div key={currentIndex} className="flash-number">
                    <div className={getNumberClass(numbers[currentIndex].val.length)}>
                      {!['5', '9'].includes(settings.level) && currentIndex > 0 && (
                        <span className={numbers[currentIndex].sign === '+' ? 'sign sign--plus' : 'sign sign--minus'}>
                          {numbers[currentIndex].sign === '+' ? '+' : '-'}
                        </span>
                      )}
                      <span>{numbers[currentIndex].val}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="progress-panel">
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${progress}%` }} />
                </div>
                <div className="progress-copy">
                  <span>İşlem</span>
                  <strong>
                    {Math.max(0, currentIndex + 1)} / {numbers.length}
                  </strong>
                </div>
              </div>
                </div>
              )}

              {view === 'input' && (
                <form onSubmit={checkAnswer} className="answer-view">
              <button type="button" onClick={goToPracticeDashboard} className="answer-dashboard-button">
                <Home size={18} />
                Ayarlara Dön
              </button>

              <div className="answer-heading">
                <Calculator size={38} />
                <h2>Sonuç Nedir?</h2>
                <p>Aklındaki sayıyı yaz ve kontrol edelim.</p>
              </div>

              <input
                autoFocus
                type="number"
                value={userAnswer}
                onChange={(event) => setUserAnswer(event.target.value)}
                placeholder="?"
                className="answer-input"
              />

              <button type="submit" className="primary-button primary-button--navy">
                Kontrol Et
              </button>
                </form>
              )}

              {view === 'result' && (
                <div className="result-view">
              <div className={wasCorrect ? 'result-icon result-icon--success' : 'result-icon result-icon--error'}>
                {wasCorrect ? <Trophy size={62} /> : <XCircle size={62} />}
              </div>

              <div className="result-title">
                <h2>{wasCorrect ? 'Harika!' : 'Bir Daha Deneyelim'}</h2>
                <p>{wasCorrect ? 'Çok güzel odaklandın.' : 'Doğru cevap burada, hazır olunca tekrar başlayabilirsin.'}</p>
              </div>

              <div className="answer-summary">
                <div className="summary-card">
                  <span>Cevabın</span>
                  <strong className={wasCorrect ? 'success-text' : 'error-text'}>{userAnswer || '0'}</strong>
                </div>
                <div className="summary-card summary-card--answer">
                  <span>Doğru Sonuç</span>
                  <strong>{correctAnswer}</strong>
                </div>
              </div>

              <button onClick={handleStart} className="primary-button" type="button">
                <RefreshCw size={19} />
                Yeniden Başlat
              </button>
              <button onClick={() => resetGame({ keepReward: true })} className="secondary-button" type="button">
                Ayarlara Dön
              </button>
                </div>
              )}
            </>
          ) : (
            <SorobanSection
              fireConfetti={fireConfetti}
              playSound={playSound}
            />
          )}
        </div>

        <AppDialog dialog={appDialog} onCancel={closeAppDialog} onConfirm={confirmAppDialog} />
      </MainCard>
      <PageFooter />
    </PageBackground>
  );
}
