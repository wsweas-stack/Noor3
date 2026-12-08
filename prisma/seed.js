import { randomBytes } from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const rootDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(rootDirectory, "server", ".env") });

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing. Add it to server/.env.");
}
if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to seed development accounts in production.");
}

const adminPassword = process.env.DEV_SEED_PASSWORD;
if (adminPassword && (adminPassword.length < 8 || adminPassword.length > 200)) {
  throw new Error("DEV_SEED_PASSWORD must be between 8 and 200 characters.");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    max: 5,
  }),
});

const testAccounts = [
  { role: "student", email: "student.demo@noor.local", full_name: "Demo Student" },
  { role: "child", email: "child.demo@noor.local", full_name: "Demo Child" },
  { role: "parent", email: "parent.demo@noor.local", full_name: "Demo Parent" },
  { role: "teacher", email: "teacher.demo@noor.local", full_name: "Demo Teacher" },
  { role: "teacher", email: "teacher.ibrahim.demo@noor.local", full_name: "ابراهيم محمد (تجريبي)" },
  { role: "admin", email: "admin.demo@noor.local", full_name: "Demo Admin" },
];

const demoPrograms = [
  {
    title: "الحفظ المنهجي للقرآن الكريم (تجريبي)",
    description: "خطة تجريبية لتقسيم الحفظ إلى مقاطع قصيرة، مع متابعة أسبوعية ومراجعة دورية. هذا المحتوى تجريبي وقابل للتعديل من الإدارة.",
  },
  {
    title: "تحسين التلاوة والتجويد (تجريبي)",
    description: "مسار تجريبي للتدرب على مخارج الحروف وأحكام التجويد من خلال القراءة والمراجعة. هذا المحتوى تجريبي وقابل للتعديل من الإدارة.",
  },
  {
    title: "تثبيت الحفظ والمراجعة (تجريبي)",
    description: "برنامج تجريبي لمراجعة المحفوظ وتقوية الاسترجاع، مع أهداف أسبوعية قابلة للتعديل. هذا المحتوى تجريبي وقابل للتعديل من الإدارة.",
  },
];

try {
  const credentials = await Promise.all(
    testAccounts.map(async (account) => ({
      ...account,
      password:
        account.role === "admin" && adminPassword
          ? adminPassword
          : randomBytes(24).toString("base64url"),
    })),
  );
  const accountsWithHashes = await Promise.all(
    credentials.map(async (account) => ({
      ...account,
      password_hash: await bcrypt.hash(account.password, 12),
    })),
  );

  const seededUsers = await prisma.$transaction(async (transaction) => {
    const users = [];
    for (const account of accountsWithHashes) {
      const existing = await transaction.users.findFirst({
        where: { email: { equals: account.email, mode: "insensitive" } },
      });
      const data = {
        full_name: account.full_name,
        email: account.email,
        password_hash: account.password_hash,
        role: account.role,
        is_active: true,
        updated_at: new Date(),
      };
      const user = existing
        ? await transaction.users.update({ where: { id: existing.id }, data })
        : await transaction.users.create({ data });
      users.push({ account, user });
    }

    const student = users.find(({ account }) => account.role === "student").user;
    const child = users.find(({ account }) => account.role === "child").user;
    const parent = users.find(({ account }) => account.role === "parent").user;
    const teacher = users.find(({ account }) => account.role === "teacher").user;
    const demoTeacher = users.find(({ account }) => account.email === "teacher.ibrahim.demo@noor.local").user;
    const admin = users.find(({ account }) => account.role === "admin").user;

    await transaction.student_profiles.upsert({
      where: { user_id: student.id },
      create: { user_id: student.id },
      update: {},
    });
    await transaction.student_profiles.upsert({
      where: { user_id: child.id },
      create: { user_id: child.id },
      update: {},
    });
    await transaction.child_profiles.upsert({
      where: { user_id: child.id },
      create: { user_id: child.id },
      update: {},
    });
    await transaction.teacher_profiles.upsert({
      where: { user_id: teacher.id },
      create: { user_id: teacher.id, is_approved: true },
      update: { is_approved: true },
    });
    await transaction.teacher_profiles.upsert({
      where: { user_id: demoTeacher.id },
      create: {
        user_id: demoTeacher.id,
        bio: "ملف تجريبي لعرض صفحة المحفظ، ولا يمثل شخصًا أو مؤهلات حقيقية.",
        specialization: "تحفيظ القرآن الكريم (بيانات تجريبية)",
        is_approved: true,
      },
      update: {
        bio: "ملف تجريبي لعرض صفحة المحفظ، ولا يمثل شخصًا أو مؤهلات حقيقية.",
        specialization: "تحفيظ القرآن الكريم (بيانات تجريبية)",
        is_approved: true,
      },
    });
    for (const [index, program] of demoPrograms.entries()) {
      const existingProgram = await transaction.platform_programs.findFirst({
        where: { title: program.title },
      });
      const data = {
        description: program.description,
        is_active: true,
        sort_order: (index + 1) * 10,
      };
      if (existingProgram) {
        await transaction.platform_programs.update({
          where: { id: existingProgram.id },
          data,
        });
      } else {
        await transaction.platform_programs.create({
          data: { ...program, ...data, created_by: admin.id },
        });
      }
    }
    await transaction.parent_child_links.upsert({
      where: { parent_id_child_id: { parent_id: parent.id, child_id: child.id } },
      create: { parent_id: parent.id, child_id: child.id, relationship: "parent" },
      update: { relationship: "parent" },
    });

    const assignment = await transaction.student_teachers.findFirst({
      where: { student_id: student.id, teacher_id: teacher.id, ended_at: null },
    });
    if (!assignment) {
      await transaction.student_teachers.create({
        data: { student_id: student.id, teacher_id: teacher.id },
      });
    }

    return users.map(({ account, user }) => ({
      role: account.role,
      email: user.email,
      password: account.password,
    }));
  });

  console.log("Development test accounts:");
  console.log(
    JSON.stringify(
      seededUsers.map(({ role, email, password }) =>
        role === "admin" && adminPassword
          ? { role, email }
          : { role, email, password },
      ),
      null,
      2,
    ),
  );
  if (adminPassword) {
    console.log("The admin password is configured in server/.env and was not printed.");
  }
} finally {
  await prisma.$disconnect();
}
