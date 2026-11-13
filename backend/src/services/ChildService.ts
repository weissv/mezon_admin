// src/services/ChildService.ts
// Сервис для работы с детьми — единый источник бизнес-логики

import { Child, Prisma, Gender, ChildStatus } from '@prisma/client';
import { BaseService, PaginationParams, SortParams, PaginatedResult } from './BaseService';
import { NotFoundError, ValidationError } from '../utils/errors';
import { ParentService } from './ParentService';
import { InvoiceService } from './InvoiceService';

// --- Interfaces ---

export interface ChildFilters {
  status?: string;
  groupId?: number;
  groupIds?: number[];
  search?: string; // multi-field: firstName, lastName, middleName
  gender?: string;
}

export interface HealthInfoInput {
  allergies?: string[];
  specialConditions?: string[];
  medications?: string[];
  notes?: string;
}

export interface ParentInput {
  id?: number;
  fullName: string;
  relation: string;
  phone?: string;
  email?: string;
  workplace?: string;
}

export interface CreateChildInput {
  firstName: string;
  lastName: string;
  middleName?: string;
  birthDate: string | Date;
  groupId: number;
  healthInfo?: HealthInfoInput;
  address?: string;
  nationality?: string;
  gender?: Gender;
  birthCertificateNumber?: string;
  contractNumber?: string; // legacy
  contractDate?: string | Date; // legacy
  contracts?: { id?: number; number: string; date: string | Date; isActive?: boolean; documentUrl?: string; documentName?: string }[];
  
  admissionOrderNumber?: string;
  admissionOrderDate?: string | Date;
  previousSchool?: string;
  admissionOrderFileUrl?: string;
  admissionOrderFileName?: string;
  dismissalOrderNumber?: string;
  dismissalOrderDate?: string | Date;
  nextSchool?: string;
  dismissalOrderFileUrl?: string;
  dismissalOrderFileName?: string;
  
  parents?: ParentInput[];
  // Legacy fields (backward compat)
  fatherName?: string;
  motherName?: string;
  parentPhone?: string;
}

export interface UpdateChildInput extends Partial<CreateChildInput> {}

// --- Response types ---

function inferMimeTypeFromUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('data:')) {
    const match = url.match(/^data:([^;]+);/);
    return match ? match[1] : null;
  }
  const lower = url.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  return null;
}

function estimateSizeFromUrl(url?: string | null): number | null {
  if (!url || !url.startsWith('data:')) return null;
  const base64Part = url.split(',')[1];
  if (!base64Part) return null;
  return Math.floor((base64Part.length * 3) / 4);
}

const groupSelect = { id: true, name: true, grade: true } as const;

const parentSelect = {
  id: true,
  fullName: true,
  relation: true,
  phone: true,
  email: true,
  workplace: true,
} as const;

const childListInclude = {
  group: { select: groupSelect },
  parents: { select: parentSelect },
  documents: {
    select: {
      id: true,
      name: true,
      category: true,
      fileType: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' as const },
  },
  _count: { select: { documents: true } },
} as const;

const childDetailInclude = {
  group: { select: { ...groupSelect, capacity: true, academicYear: true } },
  parents: { select: parentSelect },
  contracts: { orderBy: { date: 'desc' as const } },
  temporaryAbsences: { orderBy: { startDate: 'desc' as const }, take: 5 },
  enrollments: {
    include: { club: { select: { id: true, name: true } } },
    where: { status: 'ACTIVE' as const },
  },
  documents: {
    orderBy: { createdAt: 'desc' as const },
  },
} as const;

export type ChildListItem = Prisma.ChildGetPayload<{ include: typeof childListInclude }>;
export type ChildDetail = Prisma.ChildGetPayload<{ include: typeof childDetailInclude }>;

// --- Service ---

class ChildServiceClass extends BaseService<Child, CreateChildInput, UpdateChildInput> {
  protected get modelName() {
    return 'Ребёнок';
  }

  protected get allowedSortFields() {
    return ['id', 'firstName', 'lastName', 'birthDate', 'status', 'groupId', 'createdAt'];
  }

  // --- List ---

  async findMany(
    params: PaginationParams & SortParams & ChildFilters
  ): Promise<PaginatedResult<ChildListItem & { balance: number; hasDebt: boolean }>> {
    const pagination = this.buildPagination(params);
    const orderBy = this.buildOrderBy(params);

    const where: Prisma.ChildWhereInput = {};

    if (params.status) {
      where.status = params.status as ChildStatus;
    }
    if (params.groupIds && params.groupIds.length > 0) {
      where.groupId = { in: params.groupIds };
    } else if (params.groupId) {
      where.groupId = params.groupId;
    }
    if (params.gender) {
      where.gender = params.gender as Gender;
    }
    if (params.search) {
      const term = params.search.trim();
      where.OR = [
        { lastName: { contains: term, mode: 'insensitive' } },
        { firstName: { contains: term, mode: 'insensitive' } },
        { middleName: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.child.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy,
        include: childListInclude,
      }),
      this.prisma.child.count({ where }),
    ]);

    const childIds = items.map((c) => c.id);
    const billingMap = await InvoiceService.calculateChildrenBillingStates(childIds);

    const enrichedItems = items.map((item) => {
      const billing = billingMap.get(item.id) || { balance: 0, hasDebt: false };
      return {
        ...item,
        balance: billing.balance,
        hasDebt: billing.hasDebt,
      };
    });

    return this.formatPaginatedResult(enrichedItems, total, pagination);
  }

  // --- Detail ---

  async findById(id: number): Promise<ChildDetail & {
    balance: number;
    hasDebt: boolean;
    admissionOrderFileUrl?: string | null;
    admissionOrderFileName?: string | null;
    dismissalOrderFileUrl?: string | null;
    dismissalOrderFileName?: string | null;
  }> {
    const numericId = this.validateNumericId(id);

    const child = await this.prisma.child.findUnique({
      where: { id: numericId },
      include: childDetailInclude,
    });

    if (!child) {
      throw new NotFoundError(this.modelName);
    }

    const docsById = new Map((child.documents || []).map((doc) => [doc.id, doc]));
    const missingDocIds = [
      child.admissionOrderDocId,
      child.dismissalOrderDocId,
      ...(child.contracts || []).map((c) => c.documentId),
    ].filter((docId): docId is number => typeof docId === 'number' && !docsById.has(docId));

    if (missingDocIds.length > 0) {
      const extraDocs = await this.prisma.document.findMany({
        where: { id: { in: missingDocIds } },
      });
      extraDocs.forEach((doc) => docsById.set(doc.id, doc));
    }

    const admissionDoc = child.admissionOrderDocId ? docsById.get(child.admissionOrderDocId) : undefined;
    const dismissalDoc = child.dismissalOrderDocId ? docsById.get(child.dismissalOrderDocId) : undefined;

    const enrichedContracts = (child.contracts || []).map((contract) => {
      const contractDoc = contract.documentId ? docsById.get(contract.documentId) : undefined;
      return {
        ...contract,
        documentUrl: contractDoc?.fileUrl ?? null,
        documentName: contractDoc?.name ?? null,
      };
    });

    const billingMap = await InvoiceService.calculateChildrenBillingStates([numericId]);
    const billing = billingMap.get(numericId) || { balance: 0, hasDebt: false };

    return {
      ...child,
      contracts: enrichedContracts,
      admissionOrderFileUrl: admissionDoc?.fileUrl ?? null,
      admissionOrderFileName: admissionDoc?.name ?? null,
      dismissalOrderFileUrl: dismissalDoc?.fileUrl ?? null,
      dismissalOrderFileName: dismissalDoc?.name ?? null,
      balance: billing.balance,
      hasDebt: billing.hasDebt,
    };
  }

  // --- Create ---

  async create(data: CreateChildInput): Promise<ChildDetail> {
    // Validate group
    const group = await this.prisma.group.findUnique({ where: { id: data.groupId } });
    if (!group) throw new NotFoundError('Группа');

    const birthDate = this.parseDate(data.birthDate, 'дата рождения');
    // Auto-fix 2-digit years (e.g. 14 -> 2014)
    if (birthDate.getFullYear() > 10 && birthDate.getFullYear() < 100) {
      birthDate.setFullYear(2000 + birthDate.getFullYear());
    }
    this.validateBirthDate(birthDate);

    const child = await this.safeQuery(async () => {
      const childRec = await this.prisma.child.create({
        data: {
          firstName: data.firstName,
          lastName: data.lastName,
          middleName: data.middleName,
          birthDate,
          groupId: data.groupId,
          healthInfo: data.healthInfo ? (data.healthInfo as unknown as Prisma.InputJsonValue) : undefined,
          address: data.address,
          nationality: data.nationality,
          gender: data.gender,
          birthCertificateNumber: data.birthCertificateNumber,
          contractNumber: data.contractNumber,
          contractDate: data.contractDate ? this.parseDate(data.contractDate, 'дата договора') : undefined,
          admissionOrderNumber: data.admissionOrderNumber,
          admissionOrderDate: data.admissionOrderDate ? this.parseDate(data.admissionOrderDate, 'дата приказа прибытия') : undefined,
          previousSchool: data.previousSchool,
          dismissalOrderNumber: data.dismissalOrderNumber,
          dismissalOrderDate: data.dismissalOrderDate ? this.parseDate(data.dismissalOrderDate, 'дата приказа выбытия') : undefined,
          nextSchool: data.nextSchool,
          
          // Legacy fields
          fatherName: data.fatherName,
          motherName: data.motherName,
          parentPhone: data.parentPhone,
          
          // contracts handled below
        },
        include: childDetailInclude,
      });

      // Handle admission/dismissal order documents
      let admissionOrderDocId, dismissalOrderDocId;
      
      if (data.admissionOrderFileUrl) {
        const doc = await this.prisma.document.create({
          data: {
            name: data.admissionOrderFileName || (data.admissionOrderNumber ? `Приказ о прибытии №${data.admissionOrderNumber}` : 'Приказ о прибытии'),
            fileUrl: data.admissionOrderFileUrl,
            category: 'APPLICATION',
            description: 'Приказ о зачислении (прибытии)',
            fileType: inferMimeTypeFromUrl(data.admissionOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.admissionOrderFileUrl),
            issueDate: data.admissionOrderDate ? this.parseDate(data.admissionOrderDate, 'дата приказа прибытия') : null,
            childId: childRec.id,
          }
        });
        admissionOrderDocId = doc.id;
      }
      
      if (data.dismissalOrderFileUrl) {
        const doc = await this.prisma.document.create({
          data: {
            name: data.dismissalOrderFileName || (data.dismissalOrderNumber ? `Приказ об отчислении №${data.dismissalOrderNumber}` : 'Приказ о выбытии'),
            fileUrl: data.dismissalOrderFileUrl,
            category: 'APPLICATION',
            description: 'Приказ об отчислении (убытии)',
            fileType: inferMimeTypeFromUrl(data.dismissalOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.dismissalOrderFileUrl),
            issueDate: data.dismissalOrderDate ? this.parseDate(data.dismissalOrderDate, 'дата приказа выбытия') : null,
            childId: childRec.id,
          }
        });
        dismissalOrderDocId = doc.id;
      }

      if (admissionOrderDocId || dismissalOrderDocId) {
        await this.prisma.child.update({
          where: { id: childRec.id },
          data: { admissionOrderDocId, dismissalOrderDocId }
        });
      }

      // Handle contracts
      if (data.contracts) {
        for (const c of data.contracts) {
          let documentId = undefined;
          if (c.documentUrl) {
            const doc = await this.prisma.document.create({
              data: {
                name: c.documentName || `Договор №${c.number}`,
                fileUrl: c.documentUrl,
                category: 'CONTRACT',
                description: `Договор на обучение №${c.number}`,
                fileType: inferMimeTypeFromUrl(c.documentUrl),
                fileSize: estimateSizeFromUrl(c.documentUrl),
                issueDate: this.parseDate(c.date, 'дата договора'),
                childId: childRec.id,
              }
            });
            documentId = doc.id;
          }
          await this.prisma.childContract.create({
            data: {
              childId: childRec.id,
              number: c.number,
              date: this.parseDate(c.date, 'дата договора'),
              isActive: c.isActive ?? true,
              documentId
            }
          });
        }
      }
      
      return childRec;
    });

    // Create parents if provided
    if (data.parents?.length) {
      await ParentService.syncForChild(child.id, data.parents);
    }

    // LMS sync
    await this.syncWithLms(child.id, child.groupId);

    // Re-fetch with parents
    return this.findById(child.id);
  }

  // --- Update ---

  async update(id: number, data: UpdateChildInput): Promise<ChildDetail> {
    const numericId = this.validateNumericId(id);
    const existing = await this.findById(numericId);

    // Validate new group if changing
    if (data.groupId && data.groupId !== existing.groupId) {
      const group = await this.prisma.group.findUnique({ where: { id: data.groupId } });
      if (!group) throw new NotFoundError('Группа');
    }

    const updateData: Prisma.ChildUpdateInput = {};

    if (data.firstName !== undefined) updateData.firstName = data.firstName;
    if (data.lastName !== undefined) updateData.lastName = data.lastName;
    if (data.middleName !== undefined) updateData.middleName = data.middleName || null;
    if (data.birthDate !== undefined) {
      const bd = this.parseDate(data.birthDate, 'дата рождения');
      if (bd.getFullYear() > 10 && bd.getFullYear() < 100) {
        bd.setFullYear(2000 + bd.getFullYear());
      }
      this.validateBirthDate(bd);
      updateData.birthDate = bd;
    }
    if (data.groupId !== undefined) updateData.group = { connect: { id: data.groupId } };
    if (data.healthInfo !== undefined) updateData.healthInfo = data.healthInfo as unknown as Prisma.InputJsonValue;
    if (data.address !== undefined) updateData.address = data.address || null;
    if (data.nationality !== undefined) updateData.nationality = data.nationality || null;
    if (data.gender !== undefined) updateData.gender = data.gender || null;
    if (data.birthCertificateNumber !== undefined) updateData.birthCertificateNumber = data.birthCertificateNumber || null;
    if (data.contractNumber !== undefined) updateData.contractNumber = data.contractNumber || null;
    if (data.contractDate !== undefined) {
      updateData.contractDate = data.contractDate ? this.parseDate(data.contractDate, 'дата договора') : null;
    }
    
    if (data.admissionOrderNumber !== undefined) updateData.admissionOrderNumber = data.admissionOrderNumber || null;
    if (data.admissionOrderDate !== undefined) updateData.admissionOrderDate = data.admissionOrderDate ? this.parseDate(data.admissionOrderDate, 'дата приказа') : null;
    if (data.previousSchool !== undefined) updateData.previousSchool = data.previousSchool || null;
    if (data.dismissalOrderNumber !== undefined) updateData.dismissalOrderNumber = data.dismissalOrderNumber || null;
    if (data.dismissalOrderDate !== undefined) updateData.dismissalOrderDate = data.dismissalOrderDate ? this.parseDate(data.dismissalOrderDate, 'дата приказа') : null;
    if (data.nextSchool !== undefined) updateData.nextSchool = data.nextSchool || null;

    // Handle documents updates
    if (data.admissionOrderFileUrl) {
      const orderDocName = data.admissionOrderFileName || (data.admissionOrderNumber ? `Приказ о прибытии №${data.admissionOrderNumber}` : 'Приказ о прибытии');
      if (existing.admissionOrderDocId && data.admissionOrderFileUrl === existing.admissionOrderFileUrl) {
        // Не дублируем документ, если файл не менялся
      } else if (existing.admissionOrderDocId) {
        await this.prisma.document.update({
          where: { id: existing.admissionOrderDocId },
          data: {
            name: orderDocName,
            fileUrl: data.admissionOrderFileUrl,
            category: 'APPLICATION',
            fileType: inferMimeTypeFromUrl(data.admissionOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.admissionOrderFileUrl),
            issueDate: data.admissionOrderDate ? this.parseDate(data.admissionOrderDate, 'дата приказа') : null,
          }
        });
      } else {
        const doc = await this.prisma.document.create({
          data: {
            name: orderDocName,
            fileUrl: data.admissionOrderFileUrl,
            category: 'APPLICATION',
            description: 'Приказ о зачислении (прибытии)',
            fileType: inferMimeTypeFromUrl(data.admissionOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.admissionOrderFileUrl),
            issueDate: data.admissionOrderDate ? this.parseDate(data.admissionOrderDate, 'дата приказа') : null,
            childId: numericId,
          }
        });
        updateData.admissionOrderDocId = doc.id;
      }
    }
    
    if (data.dismissalOrderFileUrl) {
      const dismissalDocName = data.dismissalOrderFileName || (data.dismissalOrderNumber ? `Приказ об отчислении №${data.dismissalOrderNumber}` : 'Приказ о выбытии');
      if (existing.dismissalOrderDocId && data.dismissalOrderFileUrl === existing.dismissalOrderFileUrl) {
        // Не дублируем документ, если файл не менялся
      } else if (existing.dismissalOrderDocId) {
        await this.prisma.document.update({
          where: { id: existing.dismissalOrderDocId },
          data: {
            name: dismissalDocName,
            fileUrl: data.dismissalOrderFileUrl,
            category: 'APPLICATION',
            fileType: inferMimeTypeFromUrl(data.dismissalOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.dismissalOrderFileUrl),
            issueDate: data.dismissalOrderDate ? this.parseDate(data.dismissalOrderDate, 'дата приказа') : null,
          }
        });
      } else {
        const doc = await this.prisma.document.create({
          data: {
            name: dismissalDocName,
            fileUrl: data.dismissalOrderFileUrl,
            category: 'APPLICATION',
            description: 'Приказ об отчислении (убытии)',
            fileType: inferMimeTypeFromUrl(data.dismissalOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.dismissalOrderFileUrl),
            issueDate: data.dismissalOrderDate ? this.parseDate(data.dismissalOrderDate, 'дата приказа') : null,
            childId: numericId,
          }
        });
        updateData.dismissalOrderDocId = doc.id;
      }
    }

    // Handle contracts update
    if (data.contracts !== undefined) {
      const existingContractDocsById = new Map(
        (existing.contracts || []).map((c: any) => [c.id, c])
      );
      // First delete missing contracts
      const currentContractIds = data.contracts.filter(c => c.id).map(c => c.id as number);
      await this.prisma.childContract.deleteMany({
        where: { childId: numericId, id: { notIn: currentContractIds } }
      });
      
      // Update existing or create new
      for (const contract of data.contracts) {
        let documentId: number | undefined = undefined;
        const prevContract = contract.id ? existingContractDocsById.get(contract.id) : undefined;

        if (contract.documentUrl) {
          if (prevContract?.documentId && prevContract?.documentUrl === contract.documentUrl) {
            documentId = prevContract.documentId;
          } else if (prevContract?.documentId) {
            await this.prisma.document.update({
              where: { id: prevContract.documentId },
              data: {
                name: contract.documentName || `Договор №${contract.number}`,
                fileUrl: contract.documentUrl,
                category: 'CONTRACT',
                fileType: inferMimeTypeFromUrl(contract.documentUrl),
                fileSize: estimateSizeFromUrl(contract.documentUrl),
                issueDate: this.parseDate(contract.date, 'дата договора'),
              }
            });
            documentId = prevContract.documentId;
          } else {
            const existingByUrl = (existing.documents || []).find((d) => d.fileUrl === contract.documentUrl);
            if (existingByUrl) {
              documentId = existingByUrl.id;
            } else {
              const doc = await this.prisma.document.create({
                data: {
                  name: contract.documentName || `Договор №${contract.number}`,
                  fileUrl: contract.documentUrl,
                  category: 'CONTRACT',
                  description: `Договор на обучение №${contract.number}`,
                  fileType: inferMimeTypeFromUrl(contract.documentUrl),
                  fileSize: estimateSizeFromUrl(contract.documentUrl),
                  issueDate: this.parseDate(contract.date, 'дата договора'),
                  childId: numericId,
                }
              });
              documentId = doc.id;
            }
          }
        }

        if (contract.id) {
          await this.prisma.childContract.update({
            where: { id: contract.id },
            data: {
              number: contract.number,
              date: this.parseDate(contract.date, 'дата договора'),
              isActive: contract.isActive,
              ...(documentId ? { documentId } : {})
            }
          });
        } else {
          await this.prisma.childContract.create({
            data: {
              childId: numericId,
              number: contract.number,
              date: this.parseDate(contract.date, 'дата договора'),
              isActive: contract.isActive ?? true,
              documentId
            }
          });
        }
      }
    }

    // Legacy fields
    if (data.fatherName !== undefined) updateData.fatherName = data.fatherName || null;
    if (data.motherName !== undefined) updateData.motherName = data.motherName || null;
    if (data.parentPhone !== undefined) updateData.parentPhone = data.parentPhone || null;

    await this.safeQuery(() =>
      this.prisma.child.update({ where: { id: numericId }, data: updateData })
    );

    // Sync parents if provided
    if (data.parents !== undefined) {
      await ParentService.syncForChild(numericId, data.parents);
    }

    // LMS sync if group changed
    if (data.groupId) {
      await this.syncWithLms(numericId, data.groupId);
    }

    return this.findById(numericId);
  }

  // --- Archive (soft delete) ---

  async archive(id: number): Promise<void> {
    const numericId = this.validateNumericId(id);
    await this.findById(numericId); // ensure exists

    await this.safeQuery(() =>
      this.prisma.child.update({
        where: { id: numericId },
        data: { status: 'ARCHIVED' },
      })
    );

    // Update LMS status
    await this.prisma.lmsSchoolStudent.updateMany({
      where: { studentId: numericId },
      data: { status: 'archived' },
    });
  }

  // --- Unarchive (restore from archive) ---

  async unarchive(id: number): Promise<void> {
    const numericId = this.validateNumericId(id);
    await this.findById(numericId); // ensure exists

    await this.safeQuery(() =>
      this.prisma.child.update({
        where: { id: numericId },
        data: { status: 'ACTIVE' },
      })
    );

    // Update LMS status back to active
    await this.prisma.lmsSchoolStudent.updateMany({
      where: { studentId: numericId },
      data: { status: 'active' },
    });
  }

  // --- Hard delete (admin only) ---

  async delete(id: number): Promise<void> {
    const numericId = this.validateNumericId(id);

    // Delete all related records to avoid foreign key constraint errors
    await this.safeQuery(async () => {
      await this.prisma.$transaction([
        this.prisma.lmsSchoolStudent.deleteMany({ where: { studentId: numericId } }),
        this.prisma.clubEnrollment.deleteMany({ where: { childId: numericId } }),
        this.prisma.attendance.deleteMany({ where: { childId: numericId } }),
        this.prisma.document.deleteMany({ where: { childId: numericId } }),
        this.prisma.temporaryAbsence.deleteMany({ where: { childId: numericId } }),
        this.prisma.clubRating.deleteMany({ where: { childId: numericId } }),
        this.prisma.parent.deleteMany({ where: { childId: numericId } })
      ]);
      await this.prisma.child.delete({ where: { id: numericId } });
    });
  }

  // --- Absence management ---

  async getAbsences(childId: number) {
    const numericId = this.validateNumericId(childId);
    return this.prisma.temporaryAbsence.findMany({
      where: { childId: numericId },
      orderBy: { startDate: 'desc' },
    });
  }

  async addAbsence(childId: number, data: { startDate: string; endDate: string; reason?: string }) {
    const numericId = this.validateNumericId(childId);
    await this.findById(numericId);

    const startDate = this.parseDate(data.startDate, 'дата начала');
    const endDate = this.parseDate(data.endDate, 'дата окончания');

    if (startDate > endDate) {
      throw new ValidationError('Дата начала не может быть позже даты окончания');
    }

    // Check for overlapping absences
    const overlap = await this.prisma.temporaryAbsence.findFirst({
      where: {
        childId: numericId,
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
    });
    if (overlap) {
      throw new ValidationError('Период пересекается с существующим отсутствием');
    }

    return this.prisma.temporaryAbsence.create({
      data: { childId: numericId, startDate, endDate, reason: data.reason },
    });
  }

  async updateAbsence(absenceId: number, data: { startDate?: string; endDate?: string; reason?: string }) {
    const numericId = this.validateNumericId(absenceId, 'ID отсутствия');

    return this.safeQuery(() =>
      this.prisma.temporaryAbsence.update({
        where: { id: numericId },
        data: {
          ...(data.startDate && { startDate: this.parseDate(data.startDate) }),
          ...(data.endDate && { endDate: this.parseDate(data.endDate) }),
          ...(data.reason !== undefined && { reason: data.reason }),
        },
      })
    );
  }

  async deleteAbsence(absenceId: number): Promise<void> {
    const numericId = this.validateNumericId(absenceId, 'ID отсутствия');
    await this.safeQuery(() =>
      this.prisma.temporaryAbsence.delete({ where: { id: numericId } })
    );
  }

  // --- Document management ---

  async getChildDocuments(
    childId: number,
    options?: { category?: any; search?: string }
  ) {
    const child = await this.prisma.child.findUnique({
      where: { id: childId },
      select: { id: true, firstName: true, lastName: true, middleName: true },
    });
    if (!child) {
      throw new NotFoundError('Ребёнок не найден');
    }

    const where: any = { childId };
    if (options?.category && options.category !== 'ALL') {
      where.category = options.category;
    }
    if (options?.search && options.search.trim()) {
      const q = options.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [documents, total, categoriesCount] = await Promise.all([
      this.prisma.document.findMany({
        where,
        orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.document.count({ where: { childId } }),
      this.prisma.document.groupBy({
        by: ['category'],
        where: { childId },
        _count: { id: true },
      }),
    ]);

    const byCategory: Record<string, number> = {};
    for (const item of categoriesCount) {
      if (item.category) {
        byCategory[item.category] = item._count.id;
      }
    }

    return {
      child,
      documents,
      total,
      byCategory,
    };
  }

  async attachDocument(
    childId: number,
    data: {
      name: string;
      fileUrl: string;
      category?: any;
      description?: string | null;
      fileSize?: number | null;
      fileType?: string | null;
      issueDate?: string | Date | null;
      employeeId?: number | null;
    }
  ) {
    const child = await this.prisma.child.findUnique({ where: { id: childId } });
    if (!child) {
      throw new NotFoundError('Ребёнок не найден');
    }

    const parsedIssueDate = data.issueDate
      ? typeof data.issueDate === 'string'
        ? new Date(data.issueDate)
        : data.issueDate
      : new Date();

    return this.prisma.document.create({
      data: {
        childId,
        name: data.name.trim(),
        fileUrl: data.fileUrl,
        category: data.category || 'OTHER',
        description: data.description ? data.description.trim() : null,
        fileSize: data.fileSize ?? estimateSizeFromUrl(data.fileUrl),
        fileType: data.fileType ?? inferMimeTypeFromUrl(data.fileUrl),
        issueDate: parsedIssueDate,
        employeeId: data.employeeId ?? null,
      },
    });
  }

  async updateDocument(
    childId: number,
    documentId: number,
    data: {
      name?: string;
      fileUrl?: string;
      category?: any;
      description?: string | null;
      fileSize?: number | null;
      fileType?: string | null;
      issueDate?: string | Date | null;
    }
  ) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, childId },
    });
    if (!doc) {
      throw new NotFoundError('Документ не найден');
    }

    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.fileUrl !== undefined) updateData.fileUrl = data.fileUrl;
    if (data.category !== undefined) updateData.category = data.category;
    if (data.description !== undefined) updateData.description = data.description ? data.description.trim() : null;
    if (data.fileSize !== undefined) updateData.fileSize = data.fileSize;
    if (data.fileType !== undefined) updateData.fileType = data.fileType;
    if (data.issueDate !== undefined) {
      updateData.issueDate = data.issueDate
        ? typeof data.issueDate === 'string'
          ? new Date(data.issueDate)
          : data.issueDate
        : null;
    }

    return this.prisma.document.update({
      where: { id: documentId },
      data: updateData,
    });
  }

  async deleteDocument(childId: number, documentId: number) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, childId },
    });
    if (!doc) {
      throw new NotFoundError('Документ не найден');
    }

    await this.prisma.$transaction([
      this.prisma.child.updateMany({
        where: { id: childId, admissionOrderDocId: documentId },
        data: { admissionOrderDocId: null },
      }),
      this.prisma.child.updateMany({
        where: { id: childId, dismissalOrderDocId: documentId },
        data: { dismissalOrderDocId: null },
      }),
      this.prisma.childContract.updateMany({
        where: { childId, documentId },
        data: { documentId: null },
      }),
      this.prisma.document.delete({
        where: { id: documentId },
      }),
    ]);
  }

  // --- LMS Sync (private) ---

  private async syncWithLms(childId: number, groupId: number): Promise<void> {
    const existing = await this.prisma.lmsSchoolStudent.findFirst({
      where: { studentId: childId },
    });

    if (existing) {
      if (existing.classId !== groupId) {
        await this.prisma.lmsSchoolStudent.update({
          where: { id: existing.id },
          data: { classId: groupId },
        });
      }
    } else {
      await this.prisma.lmsSchoolStudent.create({
        data: { studentId: childId, classId: groupId, status: 'active' },
      });
    }
  }

  // --- Helpers ---

  private validateBirthDate(date: Date): void {
    const now = new Date();
    if (date > now) {
      throw new ValidationError('Дата рождения не может быть в будущем');
    }
    const minDate = new Date(now.getFullYear() - 25, now.getMonth(), now.getDate());
    if (date < minDate) {
      throw new ValidationError(`Укажите реальную дату рождения ученика (год от 2000 до ${now.getFullYear()})`);
    }
  }
}

export const ChildService = new ChildServiceClass();
