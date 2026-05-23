import { Client, Databases, ID, Query } from 'appwrite';

const endpoint = import.meta.env.VITE_APPWRITE_ENDPOINT;
const projectId = import.meta.env.VITE_APPWRITE_PROJECT_ID;
const databaseId = import.meta.env.VITE_APPWRITE_DATABASE_ID;
const practiceTableId = import.meta.env.VITE_APPWRITE_PRACTICE_TABLE_ID;

const client = new Client();

if (endpoint) client.setEndpoint(endpoint);
if (projectId) client.setProject(projectId);

export const databases = new Databases(client);

export const savePracticeSession = async (data = {}) => {
  try {
    return await databases.createDocument(databaseId, practiceTableId, ID.unique(), {
      student_name: data.student_name,
      level_name: data.level_name,
      total_questions: data.total_questions,
      correct_answers: data.correct_answers,
      wrong_answers: data.wrong_answers,
      success_rate: data.success_rate,
      time_spent: data.time_spent,
      practiced_at: data.practiced_at
    });
  } catch (error) {
    console.warn('Practice tracking failed:', error);
    return null;
  }
};

export const listPracticeSessions = async () => {
  try {
    const result = await databases.listDocuments(databaseId, practiceTableId, [
      Query.orderDesc('$createdAt'),
      Query.limit(500)
    ]);

    return result.documents || [];
  } catch (error) {
    console.warn('Practice report loading failed:', error);
    return null;
  }
};

export const getStudentPracticeSummary = async (studentName) => {
  try {
    const safeStudentName = String(studentName || '').trim();
    if (!safeStudentName) return null;

    const result = await databases.listDocuments(databaseId, practiceTableId, [
      Query.equal('student_name', safeStudentName),
      Query.limit(500)
    ]);
    const sessions = result.documents || [];
    const levelNames = new Set();
    const progressByLevel = {};
    let totalQuestions = 0;
    let totalCorrect = 0;
    let totalWrong = 0;
    let lastPracticeDate = '';

    sessions.forEach((session) => {
      const questions = Number(session.total_questions) || 0;
      const correct = Number(session.correct_answers) || 0;
      const wrong = Number(session.wrong_answers) || 0;
      const practicedAt = session.practiced_at || session.$createdAt || '';

      totalQuestions += questions;
      totalCorrect += correct;
      totalWrong += wrong;

      if (session.level_name) {
        const levelName = session.level_name;
        levelNames.add(levelName);

        const currentLevelProgress = progressByLevel[levelName] || {
          points: 0,
          attempts: 0,
          correct: 0,
          completedSets: 0
        };

        currentLevelProgress.points += correct;
        currentLevelProgress.attempts += questions;
        currentLevelProgress.correct += correct;
        currentLevelProgress.completedSets += 1;
        progressByLevel[levelName] = currentLevelProgress;
      }

      if (practicedAt && (!lastPracticeDate || new Date(practicedAt) > new Date(lastPracticeDate))) {
        lastPracticeDate = practicedAt;
      }
    });

    return {
      total_questions: totalQuestions,
      total_correct: totalCorrect,
      total_wrong: totalWrong,
      completedSets: sessions.length,
      success_rate: totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0,
      practiced_levels: Array.from(levelNames),
      last_practice_date: lastPracticeDate,
      progressByLevel
    };
  } catch (error) {
    console.warn('Student practice summary loading failed:', error);
    return null;
  }
};
