// src/routes/documents.routes.ts
import { Router } from "express";
import { Prisma, StudentDocumentCategory } from "@prisma/client";
import { prisma } from "../prisma";
import { checkRole } from "../middleware/checkRole";
import { inferMimeTypeFromUrl, estimateSizeFromUrl } from "../utils/documentHelpers";

const router = Router();

const documentInclude = {
  template: { select: { id: true, name: true } },
  employee: {
    select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
  },
  child: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      middleName: true,
      group: { select: { id: true, name: true } },
    },
  },
} as const;

// GET /api/documents - List all documents (filter by scope, category, employeeId, childId, search)
router.get("/", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const { employeeId, childId, category, scope, search } = req.query as Record<string, string | undefined>;

  const where: Prisma.DocumentWhereInput = {};
  if (employeeId) where.employeeId = Number(employeeId);
  if (childId) where.childId = Number(childId);
  if (category && category !== "ALL") {
    where.category = category as StudentDocumentCategory;
  }

  if (scope === "CHILDREN") {
    where.childId = { not: null };
  } else if (scope === "EMPLOYEES") {
    where.employeeId = { not: null };
  } else if (scope === "GENERAL") {
    where.AND = [{ childId: null }, { employeeId: null }];
  }

  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { child: { lastName: { contains: q, mode: "insensitive" } } },
      { child: { firstName: { contains: q, mode: "insensitive" } } },
      { employee: { lastName: { contains: q, mode: "insensitive" } } },
      { employee: { firstName: { contains: q, mode: "insensitive" } } },
    ];
  }

  const documents = await prisma.document.findMany({
    where,
    include: documentInclude,
    orderBy: { createdAt: "desc" },
  });

  return res.json(documents);
});

// POST /api/documents - Create new document
router.post("/", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const { name, fileUrl, templateId, employeeId, childId, category, description, fileSize, fileType, issueDate } = req.body;

  const document = await prisma.document.create({
    data: {
      name,
      fileUrl,
      category: category || "OTHER",
      description: description || null,
      fileSize: fileSize ?? estimateSizeFromUrl(fileUrl),
      fileType: fileType ?? inferMimeTypeFromUrl(fileUrl),
      issueDate: issueDate ? new Date(issueDate) : new Date(),
      templateId: templateId || null,
      employeeId: employeeId || null,
      childId: childId || null,
    },
    include: documentInclude,
  });

  return res.status(201).json(document);
});

// PUT /api/documents/:id - Update document
router.put("/:id", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const { id } = req.params;
  const { name, fileUrl, templateId, employeeId, childId, category, description, fileSize, fileType, issueDate } = req.body;

  const document = await prisma.document.update({
    where: { id: Number(id) },
    data: {
      ...(name !== undefined ? { name } : {}),
      ...(fileUrl !== undefined ? { fileUrl } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(fileSize !== undefined ? { fileSize } : {}),
      ...(fileType !== undefined ? { fileType } : {}),
      ...(issueDate !== undefined ? { issueDate: issueDate ? new Date(issueDate) : null } : {}),
      ...(templateId !== undefined ? { templateId: templateId || null } : {}),
      ...(employeeId !== undefined ? { employeeId: employeeId || null } : {}),
      ...(childId !== undefined ? { childId: childId || null } : {}),
    },
    include: documentInclude,
  });

  return res.json(document);
});

// DELETE /api/documents/:id - Delete document and clean up references in Children & Employees
router.delete("/:id", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const docId = Number(req.params.id);

  await prisma.$transaction([
    prisma.child.updateMany({
      where: { admissionOrderDocId: docId },
      data: { admissionOrderDocId: null },
    }),
    prisma.child.updateMany({
      where: { dismissalOrderDocId: docId },
      data: { dismissalOrderDocId: null },
    }),
    prisma.childContract.updateMany({
      where: { documentId: docId },
      data: { documentId: null },
    }),
    prisma.employee.updateMany({
      where: { hireOrderDocId: docId },
      data: { hireOrderDocId: null },
    }),
    prisma.employee.updateMany({
      where: { fireOrderDocId: docId },
      data: { fireOrderDocId: null },
    }),
    prisma.employeeContract.updateMany({
      where: { documentId: docId },
      data: { documentId: null },
    }),
    prisma.schoolOrder.updateMany({
      where: { documentId: docId },
      data: { documentId: null },
    }),
    prisma.document.delete({
      where: { id: docId },
    }),
  ]);

  return res.status(204).send();
});

// --- DocumentTemplate CRUD ---

// GET /api/documents/templates - List all templates
router.get("/templates", checkRole(["DEPUTY", "ADMIN"]), async (req, res) => {
  const { search } = req.query;
  const templates = await prisma.documentTemplate.findMany({
    where: search ? { name: { contains: search as string, mode: 'insensitive' } } : {},
    orderBy: { name: "asc" },
  });
  
  return res.json(templates);
});

// POST /api/documents/templates - Create new template
router.post("/templates", checkRole(["ADMIN"]), async (req, res) => {
  const { name, content } = req.body;
  
  const template = await prisma.documentTemplate.create({
    data: { name, content },
  });
  
  return res.status(201).json(template);
});

// PUT /api/documents/templates/:id - Update template
router.put("/templates/:id", checkRole(["ADMIN"]), async (req, res) => {
  const { id } = req.params;
  const { name, content } = req.body;
  
  const template = await prisma.documentTemplate.update({
    where: { id: Number(id) },
    data: { name, content },
  });
  
  return res.json(template);
});

// DELETE /api/documents/templates/:id - Delete template
router.delete("/templates/:id", checkRole(["ADMIN"]), async (req, res) => {
  const { id } = req.params;
  
  await prisma.documentTemplate.delete({
    where: { id: Number(id) },
  });
  
  return res.status(204).send();
});

export default router;
