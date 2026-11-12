CREATE OR REPLACE VIEW session_balances AS
SELECT
  students.user_id AS student_id,
  COALESCE(SUM(credits.amount_delta) FILTER (WHERE credits.amount_delta > 0), 0)::INTEGER
    AS total_sessions,
  COALESCE(-SUM(credits.amount_delta) FILTER (WHERE credits.reason = 'attendance'), 0)::INTEGER
    AS used_sessions,
  COALESCE(SUM(credits.amount_delta), 0)::INTEGER AS remaining_sessions
FROM student_profiles AS students
LEFT JOIN session_credit_transactions AS credits ON credits.student_id = students.user_id
GROUP BY students.user_id;
