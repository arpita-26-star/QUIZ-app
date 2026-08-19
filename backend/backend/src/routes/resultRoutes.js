const express = require("express");

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

const pool = require("../config/db");

const router = express.Router();


// ======================================================
// STUDENT - SUBMIT QUIZ
// ======================================================

router.post(
    "/:quizId/submit",
    authenticateToken,
    authorizeRoles("STUDENT"),
    async (req, res) => {

        const client = await pool.connect();

        try {

            const quizId = req.params.quizId;
            const studentId = req.user.id;
            const answers = req.body.answers || {};

            console.log(
                "ANSWERS RECEIVED BY BACKEND:",
                answers
            );


            // ==================================================
            // GET QUESTIONS
            // ==================================================

            const result = await client.query(
                `SELECT
                    id,
                    correct_answer
                 FROM questions
                 WHERE quiz_id = $1
                 ORDER BY id ASC`,
                [quizId]
            );

            const questions = result.rows;


            if (questions.length === 0) {

                return res.status(404).json({
                    success: false,
                    message: "No questions found for this quiz"
                });

            }


            // ==================================================
            // CALCULATE SCORE
            // ==================================================

            let score = 0;


            questions.forEach((question) => {

                const studentAnswer =
                    answers[question.id];

                console.log(
                    `Question ${question.id}:`,
                    "Student answer =",
                    studentAnswer,
                    "Correct answer =",
                    question.correct_answer
                );


                /*
                 FRONTEND:
                 0 = Option A
                 1 = Option B
                 2 = Option C
                 3 = Option D

                 DATABASE:
                 1 = Option A
                 2 = Option B
                 3 = Option C
                 4 = Option D

                 Therefore:
                 frontend answer + 1 = database answer
                */

                if (
                    studentAnswer !== undefined &&
                    Number(studentAnswer) + 1 ===
                    Number(question.correct_answer)
                ) {

                    score++;

                }

            });


            // ==================================================
            // TOTAL QUESTIONS
            // ==================================================

            const totalQuestions =
                questions.length;


            // ==================================================
            // PERCENTAGE
            // ==================================================

            const percentage =
                (score / totalQuestions) * 100;


            // ==================================================
            // PASS / FAIL
            // ==================================================

            const status =
                percentage >= 50
                    ? "PASS"
                    : "FAIL";


            // ==================================================
            // START TRANSACTION
            // ==================================================

            await client.query("BEGIN");


            // ==================================================
            // SAVE ATTEMPT
            // ==================================================

            const attemptResult = await client.query(
                `INSERT INTO quiz_attempts
                (
                    student_id,
                    quiz_id,
                    score,
                    total_questions,
                    percentage,
                    status
                )
                VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING id`,
                [
                    studentId,
                    quizId,
                    score,
                    totalQuestions,
                    percentage,
                    status
                ]
            );


            const attemptId =
                attemptResult.rows[0].id;


            // ==================================================
            // SAVE EACH ANSWER
            // ==================================================

            for (const question of questions) {

                const selectedAnswer =
                    answers[question.id] ?? null;


                const isCorrect =
                    selectedAnswer !== null &&
                    Number(selectedAnswer) + 1 ===
                    Number(question.correct_answer);


                await client.query(
                    `INSERT INTO quiz_answers
                    (
                        attempt_id,
                        question_id,
                        selected_answer,
                        is_correct
                    )
                    VALUES ($1, $2, $3, $4)`,
                    [
                        attemptId,
                        question.id,
                        selectedAnswer,
                        isCorrect
                    ]
                );

            }


            // ==================================================
            // COMMIT
            // ==================================================

            await client.query("COMMIT");


            // ==================================================
            // RESPONSE
            // ==================================================

            res.json({

                success: true,

                message:
                    "Quiz submitted successfully",

                attemptId:
                    attemptId,

                score:
                    score,

                totalQuestions:
                    totalQuestions,

                percentage:
                    percentage,

                status:
                    status

            });


        } catch (error) {

            await client.query("ROLLBACK");

            console.error(
                "Submit quiz error:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Failed to submit quiz",

                error:
                    error.message

            });


        } finally {

            client.release();

        }

    }
);


// ======================================================
// GET ATTEMPT RESULT
// ======================================================

router.get(
    "/attempt/:attemptId",
    authenticateToken,
    authorizeRoles("STUDENT"),
    async (req, res) => {

        try {

            const attemptId =
                req.params.attemptId;

            const studentId =
                req.user.id;


            const result =
                await pool.query(
                    `SELECT
                        qa.id,
                        qa.quiz_id,
                        qa.score,
                        qa.total_questions,
                        qa.percentage,
                        qa.status,
                        qa.started_at,
                        qa.completed_at,
                        q.title AS quiz_title
                     FROM quiz_attempts qa
                     JOIN quizzes q
                       ON qa.quiz_id = q.id
                     WHERE qa.id = $1
                       AND qa.student_id = $2`,
                    [
                        attemptId,
                        studentId
                    ]
                );


            if (result.rows.length === 0) {

                return res.status(404).json({
                    success: false,
                    message: "Attempt not found"
                });

            }


            res.json({

                success: true,

                result:
                    result.rows[0]

            });


        } catch (error) {

            console.error(
                "Get attempt result error:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Failed to load result"

            });

        }

    }
);


// ======================================================
// STUDENT - HISTORY
// ======================================================

router.get(
    "/student/history",
    authenticateToken,
    authorizeRoles("STUDENT"),
    async (req, res) => {

        try {

            const studentId =
                req.user.id;


            const result =
                await pool.query(
                    `SELECT
                        qa.id AS attempt_id,
                        q.title AS quiz_title,
                        qa.score,
                        qa.total_questions,
                        qa.percentage,
                        qa.status,
                        qa.started_at,
                        qa.completed_at
                     FROM quiz_attempts qa
                     JOIN quizzes q
                       ON qa.quiz_id = q.id
                     WHERE qa.student_id = $1
                     ORDER BY qa.id DESC`,
                    [studentId]
                );


            res.json({

                success: true,

                attempts:
                    result.rows

            });


        } catch (error) {

            console.error(
                "Student history error:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Failed to load student history"

            });

        }

    }
);


// ======================================================
// ADMIN - ALL RESULTS
// ======================================================

router.get(
    "/admin/all",
    authenticateToken,
    authorizeRoles("ADMIN"),
    async (req, res) => {

        try {

            const result =
                await pool.query(
                    `SELECT
                        qa.id AS attempt_id,
                        u.id AS student_id,
                        u.name AS student_name,
                        u.email,
                        q.id AS quiz_id,
                        q.title AS quiz_title,
                        qa.score,
                        qa.total_questions,
                        qa.percentage,
                        qa.status,
                        qa.started_at,
                        qa.completed_at
                     FROM quiz_attempts qa
                     JOIN users u
                       ON qa.student_id = u.id
                     JOIN quizzes q
                       ON qa.quiz_id = q.id
                     ORDER BY qa.id DESC`
                );


            res.json({

                success: true,

                results:
                    result.rows

            });


        } catch (error) {

            console.error(
                "Admin results error:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Failed to load results"

            });

        }

    }
);


// ======================================================
// ATTEMPT REVIEW
// ======================================================

router.get(
    "/attempt/:attemptId/review",
    authenticateToken,
    authorizeRoles("STUDENT"),
    async (req, res) => {

        try {

            const attemptId =
                req.params.attemptId;

            const studentId =
                req.user.id;


            const result =
                await pool.query(
                    `SELECT
                        qa.question_id,
                        q.question_text,
                        q.option_a,
                        q.option_b,
                        q.option_c,
                        q.option_d,
                        q.correct_answer,
                        qa.selected_answer,
                        qa.is_correct
                     FROM quiz_answers qa
                     JOIN quiz_attempts a
                       ON qa.attempt_id = a.id
                     JOIN questions q
                       ON qa.question_id = q.id
                     WHERE qa.attempt_id = $1
                       AND a.student_id = $2
                     ORDER BY qa.question_id ASC`,
                    [
                        attemptId,
                        studentId
                    ]
                );


            res.json({

                success: true,

                answers:
                    result.rows

            });


        } catch (error) {

            console.error(
                "Review answers error:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Failed to load answer review"

            });

        }

    }
);


// ======================================================
// ADMIN - ANALYTICS
// ======================================================

router.get(
    "/admin/analytics",
    authenticateToken,
    authorizeRoles("ADMIN"),
    async (req, res) => {

        try {

            const result =
                await pool.query(
                    `SELECT
                        COUNT(*) AS total_attempts,
                        COALESCE(SUM(score), 0) AS total_score,
                        COALESCE(AVG(percentage), 0) AS average_percentage
                     FROM quiz_attempts`
                );


            res.json({

                success: true,

                analytics:
                    result.rows[0]

            });


        } catch (error) {

            console.error(
                "Admin analytics error:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Failed to load analytics"

            });

        }

    }
);


// ======================================================
// ADMIN - QUIZ STATISTICS
// ======================================================

router.get(
    "/admin/quiz-statistics",
    authenticateToken,
    authorizeRoles("ADMIN"),
    async (req, res) => {

        try {

            const result =
                await pool.query(
                    `SELECT
                        q.id AS quiz_id,
                        q.title,
                        COUNT(qa.id) AS attempts,
                        COALESCE(AVG(qa.percentage), 0) AS average_percentage
                     FROM quizzes q
                     LEFT JOIN quiz_attempts qa
                       ON q.id = qa.quiz_id
                     GROUP BY q.id, q.title
                     ORDER BY q.id DESC`
                );


            res.json({

                success: true,

                statistics:
                    result.rows

            });


        } catch (error) {

            console.error(
                "Quiz statistics error:",
                error
            );


            res.status(500).json({

                success: false,

                message:
                    "Failed to load quiz statistics"

            });

        }

    }
);


module.exports = router;