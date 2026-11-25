// src/services/EmployeeService.ts
// Сервис для работы с сотрудниками

import { Employee, Prisma, StudentDocumentCategory } from '@prisma/client';
import { BaseService, PaginationParams, SortParams, PaginatedResult } from './BaseService';
import { NotFoundError } from '../utils/errors';
import { inferMimeTypeFromUrl, estimateSizeFromUrl } from '../utils/documentHelpers';
import bcrypt from 'bcryptjs';

export interface EmployeeFilters {
  position?: string;
  lastName?: string;
  hasUser?: boolean;
  search?: string;
  category?: string;
}

export interface CreateEmployeeInput {
  firstName: string;
  lastName: string;
  middleName?: string;
  birthDate?: string | Date;
  position: string;
  rate: number;
  hireDate: string | Date;
  fireDate?: string | Date;
  hireOrderNumber?: string;
  fireOrderNumber?: string;
  fireOrderDate?: string | Date;
  hireOrderDate?: string | Date;
  contractEndDate?: string | Date;
  medicalCheckupDate?: string | Date;
  attestationDate?: string | Date;
  status?: string;
  hireOrderFileUrl?: string;
  hireOrderFileName?: string;
  fireOrderFileUrl?: string;
  fireOrderFileName?: string;
  contracts?: { id?: number; type: any; number: string; date: string | Date; isActive?: boolean; documentUrl?: string; documentName?: string }[];
  subjectIds?: number[];
  user?: {
    email: string;
    password: string;
    role: string;
  };
}

export interface UpdateEmployeeInput extends Partial<Omit<CreateEmployeeInput, 'user'>> {}

export interface EmployeeWithUser extends Employee {
  user: { id: number; email: string; role: string } | null;
}

class EmployeeServiceClass extends BaseService<Employee, CreateEmployeeInput, UpdateEmployeeInput> {
  protected get modelName() {
    return 'Сотрудник';
  }

  protected get allowedSortFields() {
    return ['id', 'firstName', 'lastName', 'position', 'hireDate', 'rate', 'createdAt'];
  }

  /**
   * Получить список сотрудников с фильтрами и пагинацией
   */
  async findMany(
    params: PaginationParams & SortParams & EmployeeFilters
  ): Promise<PaginatedResult<EmployeeWithUser>> {
    const pagination = this.buildPagination(params);
    const orderBy = this.buildOrderBy(params);
    
    const where: Prisma.EmployeeWhereInput = {};
    
    if (params.category === 'ARCHIVED') {
      where.status = 'ARCHIVED';
    } else {
      where.status = 'ACTIVE';
    }
    
    if (params.search) {
      where.OR = [
        { firstName: { contains: params.search, mode: 'insensitive' } },
        { lastName: { contains: params.search, mode: 'insensitive' } },
        { position: { contains: params.search, mode: 'insensitive' } }
      ];
    } else {
      if (params.position) {
        where.position = { contains: params.position, mode: 'insensitive' };
      }
      if (params.lastName) {
        where.lastName = { contains: params.lastName, mode: 'insensitive' };
      }
    }
    
    if (params.category) {
      if (params.category === 'CONTRACT') {
        where.contracts = { some: { isActive: true, type: { in: ['MAIN', 'PART_TIME'] } } };
      } else if (params.category === 'GPH') {
        where.contracts = { some: { isActive: true, type: 'CONTRACTOR' } };
      } else if (params.category === 'ADMIN') {
        const adminCondition = { OR: [{ user: { role: { in: ['ADMIN', 'DEPUTY', 'DIRECTOR', 'ZAVHOZ'] } } }, { position: { contains: 'директор', mode: 'insensitive' } }, { position: { contains: 'админ', mode: 'insensitive' } }, { position: { contains: 'завуч', mode: 'insensitive' } }, { position: { contains: 'завхоз', mode: 'insensitive' } }, { position: { contains: 'ахо', mode: 'insensitive' } }] };
        where.AND = [adminCondition] as any;
      } else if (params.category === 'TEACHER') {
        const teacherCondition = { OR: [{ user: { role: 'TEACHER' } }, { position: { contains: 'учитель', mode: 'insensitive' } }, { position: { contains: 'педагог', mode: 'insensitive' } }, { position: { contains: 'преподаватель', mode: 'insensitive' } }] };
        where.AND = [teacherCondition] as any;
      }
    }

    const [items, total] = await Promise.all([
      this.prisma.employee.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy,
        include: { 
          user: { 
            select: { id: true, email: true, role: true } 
          },
          contracts: { orderBy: { date: 'desc' as const } },
          documents: {
            select: {
              id: true,
              name: true,
              fileUrl: true,
              category: true,
              fileType: true,
              fileSize: true,
              issueDate: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'desc' as const },
          },
          _count: { select: { documents: true, orders: true } },
        },
      }),
      this.prisma.employee.count({ where }),
    ]);

    const enriched = await this.enrichEmployeesWithDocUrls(items);
    return this.formatPaginatedResult(enriched as EmployeeWithUser[], total, pagination);
  }

  /**
   * Обогатить записи сотрудников ссылками на сканы приказов и договоров из таблицы Document
   */
  private async enrichEmployeesWithDocUrls<T extends {
    id: number;
    hireOrderDocId?: number | null;
    fireOrderDocId?: number | null;
    contracts?: { id: number; documentId?: number | null }[];
  }>(employees: T[]) {
    if (employees.length === 0) return employees;

    const docIds = new Set<number>();
    for (const emp of employees) {
      if (emp.hireOrderDocId) docIds.add(emp.hireOrderDocId);
      if (emp.fireOrderDocId) docIds.add(emp.fireOrderDocId);
      for (const c of emp.contracts || []) {
        if (c.documentId) docIds.add(c.documentId);
      }
    }

    const docsMap = new Map<number, { id: number; name: string; fileUrl: string }>();
    if (docIds.size > 0) {
      const docs = await this.prisma.document.findMany({
        where: { id: { in: Array.from(docIds) } },
        select: { id: true, name: true, fileUrl: true },
      });
      for (const doc of docs) {
        docsMap.set(doc.id, doc);
      }
    }

    return employees.map((emp) => {
      const hireDoc = emp.hireOrderDocId ? docsMap.get(emp.hireOrderDocId) : undefined;
      const fireDoc = emp.fireOrderDocId ? docsMap.get(emp.fireOrderDocId) : undefined;
      return {
        ...emp,
        hireOrderFileUrl: hireDoc?.fileUrl ?? null,
        hireOrderFileName: hireDoc?.name ?? null,
        fireOrderFileUrl: fireDoc?.fileUrl ?? null,
        fireOrderFileName: fireDoc?.name ?? null,
        contracts: (emp.contracts || []).map((c) => {
          const contractDoc = c.documentId ? docsMap.get(c.documentId) : undefined;
          return {
            ...c,
            documentUrl: contractDoc?.fileUrl ?? null,
            documentName: contractDoc?.name ?? null,
          };
        }),
      };
    });
  }

  /**
   * Получить сотрудника по ID
   */
  async findById(id: number): Promise<EmployeeWithUser & Record<string, any>> {
    const numericId = this.validateNumericId(id);
    
    const employee = await this.prisma.employee.findUnique({
      where: { id: numericId },
      include: { 
        user: { 
          select: { id: true, email: true, role: true } 
        },
        contracts: { orderBy: { date: 'desc' as const } },
        teacherSubjects: { include: { subject: true } }, // Subject relation uses teacherSubjects
        documents: {
          orderBy: { createdAt: 'desc' as const },
        },
        orders: {
          include: {
            document: {
              select: {
                id: true,
                name: true,
                fileUrl: true,
                category: true,
                fileSize: true,
                fileType: true,
                issueDate: true,
              },
            },
            template: { select: { id: true, name: true, content: true } },
          },
          orderBy: [{ orderDate: 'desc' as const }, { id: 'desc' as const }],
        },
        _count: { select: { documents: true, orders: true } },
      },
    });

    if (!employee) {
      throw new NotFoundError(this.modelName);
    }

    const [enriched] = await this.enrichEmployeesWithDocUrls([employee]);
    return enriched as EmployeeWithUser & Record<string, any>;
  }

  /**
   * Создать сотрудника
   */
  async create(data: CreateEmployeeInput): Promise<{ emp: Employee; usr: any | null }> {
    const { user, ...employeeData } = data;

    return this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.create({
        data: {
          firstName: employeeData.firstName,
          lastName: employeeData.lastName,
          middleName: employeeData.middleName,
          birthDate: employeeData.birthDate ? this.parseDate(employeeData.birthDate) : undefined,
          position: employeeData.position,
          rate: employeeData.rate,
          hireDate: this.parseDate(employeeData.hireDate),
          fireDate: employeeData.fireDate ? this.parseDate(employeeData.fireDate) : undefined,
          hireOrderNumber: employeeData.hireOrderNumber,
          hireOrderDate: employeeData.hireOrderDate ? this.parseDate(employeeData.hireOrderDate) : undefined,
          fireOrderNumber: employeeData.fireOrderNumber,
          fireOrderDate: employeeData.fireOrderDate ? this.parseDate(employeeData.fireOrderDate) : undefined,
          contractEndDate: employeeData.contractEndDate ? this.parseDate(employeeData.contractEndDate) : undefined,
          medicalCheckupDate: employeeData.medicalCheckupDate ? this.parseDate(employeeData.medicalCheckupDate) : undefined,
          attestationDate: employeeData.attestationDate ? this.parseDate(employeeData.attestationDate) : undefined,
          status: (employeeData.status as any) || 'ACTIVE',
        },
      });

      // Handle hire/fire order documents
      let hireOrderDocId, fireOrderDocId;
      
      if (employeeData.hireOrderFileUrl) {
        const doc = await tx.document.create({
          data: {
            name: employeeData.hireOrderFileName || (employeeData.hireOrderNumber ? `Приказ о приёме №${employeeData.hireOrderNumber}` : 'Приказ о приёме'),
            fileUrl: employeeData.hireOrderFileUrl,
            category: 'ORDER',
            description: 'Приказ о приёме на работу',
            fileType: inferMimeTypeFromUrl(employeeData.hireOrderFileUrl),
            fileSize: estimateSizeFromUrl(employeeData.hireOrderFileUrl),
            issueDate: employeeData.hireOrderDate ? this.parseDate(employeeData.hireOrderDate) : this.parseDate(employeeData.hireDate),
            employeeId: emp.id,
          },
        });
        hireOrderDocId = doc.id;
      }
      
      if (employeeData.fireOrderFileUrl) {
        const doc = await tx.document.create({
          data: {
            name: employeeData.fireOrderFileName || (employeeData.fireOrderNumber ? `Приказ об увольнении №${employeeData.fireOrderNumber}` : 'Приказ об увольнении'),
            fileUrl: employeeData.fireOrderFileUrl,
            category: 'ORDER',
            description: 'Приказ об увольнении',
            fileType: inferMimeTypeFromUrl(employeeData.fireOrderFileUrl),
            fileSize: estimateSizeFromUrl(employeeData.fireOrderFileUrl),
            issueDate: employeeData.fireOrderDate ? this.parseDate(employeeData.fireOrderDate) : null,
            employeeId: emp.id,
          },
        });
        fireOrderDocId = doc.id;
      }

      if (hireOrderDocId || fireOrderDocId) {
        await tx.employee.update({
          where: { id: emp.id },
          data: { hireOrderDocId, fireOrderDocId }
        });
      }

      const fullEmpName = `${employeeData.lastName} ${employeeData.firstName}`.trim();
      if (employeeData.hireOrderNumber || hireOrderDocId) {
        const orderDate = employeeData.hireOrderDate
          ? this.parseDate(employeeData.hireOrderDate)
          : this.parseDate(employeeData.hireDate);
        await this.syncOrderFromEmployee(tx, {
          employeeId: emp.id,
          type: 'HIRE',
          number: employeeData.hireOrderNumber,
          title: `Приказ о приёме на работу: ${fullEmpName}`,
          orderDate,
          effectiveDate: this.parseDate(employeeData.hireDate),
          documentId: hireOrderDocId ?? null,
        });
      }
      if (employeeData.fireOrderNumber || fireOrderDocId) {
        const orderDate = employeeData.fireOrderDate
          ? this.parseDate(employeeData.fireOrderDate)
          : employeeData.fireDate
            ? this.parseDate(employeeData.fireDate)
            : new Date();
        await this.syncOrderFromEmployee(tx, {
          employeeId: emp.id,
          type: 'FIRE',
          number: employeeData.fireOrderNumber,
          title: `Приказ об увольнении: ${fullEmpName}`,
          orderDate,
          effectiveDate: employeeData.fireDate ? this.parseDate(employeeData.fireDate) : orderDate,
          documentId: fireOrderDocId ?? null,
        });
      }

      // Handle contracts
      if (employeeData.contracts) {
        for (const c of employeeData.contracts) {
          let documentId = undefined;
          if (c.documentUrl) {
            const doc = await tx.document.create({
              data: {
                name: c.documentName || `Трудовой договор №${c.number}`,
                fileUrl: c.documentUrl,
                category: 'CONTRACT',
                description: `Договор с сотрудником №${c.number}`,
                fileType: inferMimeTypeFromUrl(c.documentUrl),
                fileSize: estimateSizeFromUrl(c.documentUrl),
                issueDate: this.parseDate(c.date),
                employeeId: emp.id,
              },
            });
            documentId = doc.id;
          }
          await tx.employeeContract.create({
            data: {
              employeeId: emp.id,
              type: c.type,
              number: c.number,
              date: this.parseDate(c.date),
              isActive: c.isActive ?? true,
              documentId
            }
          });
        }
      }

      // Create subject associations if provided
      if (data.subjectIds && data.subjectIds.length > 0) {
        await tx.teacherSubject.createMany({
          data: data.subjectIds.map((subjectId: number) => ({
            employeeId: emp.id,
            subjectId,
            isPrimary: false,
          })),
        });
      }

      let usr = null;
      if (user) {
        const passwordHash = await bcrypt.hash(user.password, 10);
        usr = await tx.user.create({
          data: {
            email: user.email,
            passwordHash,
            role: user.role as any,
            employeeId: emp.id,
          },
        });
      }

      return { emp, usr };
    });
  }

  /**
   * Обновить данные сотрудника
   */
  async update(id: number, data: UpdateEmployeeInput): Promise<Employee> {
    const numericId = this.validateNumericId(id);
    
    // Проверяем существование и загружаем текущие ссылки на документы
    const existing = await this.findById(numericId);

    const updateData: Prisma.EmployeeUpdateInput = {};
    
    if (data.firstName) updateData.firstName = data.firstName;
    if (data.lastName) updateData.lastName = data.lastName;
    if (data.middleName !== undefined) updateData.middleName = data.middleName;
    if (data.birthDate !== undefined) updateData.birthDate = data.birthDate ? this.parseDate(data.birthDate) : null;
    if (data.position) updateData.position = data.position;
    if (data.rate !== undefined) updateData.rate = data.rate;
    if (data.hireDate) updateData.hireDate = this.parseDate(data.hireDate);
    if (data.fireDate !== undefined) updateData.fireDate = data.fireDate ? this.parseDate(data.fireDate) : null;
    if (data.hireOrderNumber !== undefined) updateData.hireOrderNumber = data.hireOrderNumber || null;
    if (data.hireOrderDate !== undefined) updateData.hireOrderDate = data.hireOrderDate ? this.parseDate(data.hireOrderDate) : null;
    if (data.fireOrderNumber !== undefined) updateData.fireOrderNumber = data.fireOrderNumber || null;
    if (data.fireOrderDate !== undefined) updateData.fireOrderDate = data.fireOrderDate ? this.parseDate(data.fireOrderDate) : null;
    if (data.contractEndDate !== undefined) updateData.contractEndDate = data.contractEndDate ? this.parseDate(data.contractEndDate) : null;
    if (data.medicalCheckupDate !== undefined) updateData.medicalCheckupDate = data.medicalCheckupDate ? this.parseDate(data.medicalCheckupDate) : null;
    if (data.attestationDate !== undefined) updateData.attestationDate = data.attestationDate ? this.parseDate(data.attestationDate) : null;
    if (data.status !== undefined) updateData.status = data.status as any;

    // Handle documents updates without duplicating unchanged files
    let resolvedHireOrderDocId = existing.hireOrderDocId ?? null;
    if (data.hireOrderFileUrl) {
      const docName = data.hireOrderFileName || (data.hireOrderNumber ? `Приказ о приёме №${data.hireOrderNumber}` : 'Приказ о приёме');
      if (existing.hireOrderDocId && data.hireOrderFileUrl === existing.hireOrderFileUrl) {
        // Не дублируем документ, если скан не изменился
      } else if (existing.hireOrderDocId) {
        await this.prisma.document.update({
          where: { id: existing.hireOrderDocId },
          data: {
            name: docName,
            fileUrl: data.hireOrderFileUrl,
            category: 'ORDER',
            fileType: inferMimeTypeFromUrl(data.hireOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.hireOrderFileUrl),
            issueDate: data.hireOrderDate ? this.parseDate(data.hireOrderDate) : null,
          },
        });
      } else {
        const doc = await this.prisma.document.create({
          data: {
            name: docName,
            fileUrl: data.hireOrderFileUrl,
            category: 'ORDER',
            description: 'Приказ о приёме на работу',
            fileType: inferMimeTypeFromUrl(data.hireOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.hireOrderFileUrl),
            issueDate: data.hireOrderDate ? this.parseDate(data.hireOrderDate) : null,
            employeeId: numericId,
          },
        });
        updateData.hireOrderDocId = doc.id;
        resolvedHireOrderDocId = doc.id;
      }
    }
    
    let resolvedFireOrderDocId = existing.fireOrderDocId ?? null;
    if (data.fireOrderFileUrl) {
      const docName = data.fireOrderFileName || (data.fireOrderNumber ? `Приказ об увольнении №${data.fireOrderNumber}` : 'Приказ об увольнении');
      if (existing.fireOrderDocId && data.fireOrderFileUrl === existing.fireOrderFileUrl) {
        // Не дублируем документ, если скан не изменился
      } else if (existing.fireOrderDocId) {
        await this.prisma.document.update({
          where: { id: existing.fireOrderDocId },
          data: {
            name: docName,
            fileUrl: data.fireOrderFileUrl,
            category: 'ORDER',
            fileType: inferMimeTypeFromUrl(data.fireOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.fireOrderFileUrl),
            issueDate: data.fireOrderDate ? this.parseDate(data.fireOrderDate) : null,
          },
        });
      } else {
        const doc = await this.prisma.document.create({
          data: {
            name: docName,
            fileUrl: data.fireOrderFileUrl,
            category: 'ORDER',
            description: 'Приказ об увольнении',
            fileType: inferMimeTypeFromUrl(data.fireOrderFileUrl),
            fileSize: estimateSizeFromUrl(data.fireOrderFileUrl),
            issueDate: data.fireOrderDate ? this.parseDate(data.fireOrderDate) : null,
            employeeId: numericId,
          },
        });
        updateData.fireOrderDocId = doc.id;
        resolvedFireOrderDocId = doc.id;
      }
    }

    if (data.contracts !== undefined) {
      const existingContractsById = new Map<number, any>(
        (existing.contracts || []).map((c: any) => [c.id, c])
      );
      const currentContractIds = data.contracts.filter(c => c.id).map(c => c.id as number);
      await this.prisma.employeeContract.deleteMany({
        where: { employeeId: numericId, id: { notIn: currentContractIds } }
      });
      
      for (const contract of data.contracts) {
        let documentId: number | undefined = undefined;
        const prevContract = contract.id ? existingContractsById.get(contract.id) : undefined;

        if (contract.documentUrl) {
          if (prevContract?.documentId && prevContract?.documentUrl === contract.documentUrl) {
            documentId = prevContract.documentId;
          } else if (prevContract?.documentId) {
            await this.prisma.document.update({
              where: { id: prevContract.documentId },
              data: {
                name: contract.documentName || `Трудовой договор №${contract.number}`,
                fileUrl: contract.documentUrl,
                category: 'CONTRACT',
                fileType: inferMimeTypeFromUrl(contract.documentUrl),
                fileSize: estimateSizeFromUrl(contract.documentUrl),
                issueDate: this.parseDate(contract.date),
              },
            });
            documentId = prevContract.documentId;
          } else {
            const doc = await this.prisma.document.create({
              data: {
                name: contract.documentName || `Трудовой договор №${contract.number}`,
                fileUrl: contract.documentUrl,
                category: 'CONTRACT',
                description: `Договор с сотрудником №${contract.number}`,
                fileType: inferMimeTypeFromUrl(contract.documentUrl),
                fileSize: estimateSizeFromUrl(contract.documentUrl),
                issueDate: this.parseDate(contract.date),
                employeeId: numericId,
              },
            });
            documentId = doc.id;
          }
        }

        if (contract.id) {
          await this.prisma.employeeContract.update({
            where: { id: contract.id },
            data: {
              type: contract.type,
              number: contract.number,
              date: this.parseDate(contract.date),
              isActive: contract.isActive,
              ...(documentId ? { documentId } : {})
            }
          });
        } else {
          await this.prisma.employeeContract.create({
            data: {
              employeeId: numericId,
              type: contract.type,
              number: contract.number,
              date: this.parseDate(contract.date),
              isActive: contract.isActive ?? true,
              documentId
            }
          });
        }
      }
    }

    if (data.subjectIds !== undefined) {
      await this.prisma.teacherSubject.deleteMany({
        where: { employeeId: numericId }
      });
        if (data.subjectIds.length > 0) {
          await this.prisma.teacherSubject.createMany({
            data: data.subjectIds.map((subjectId: number) => ({
              employeeId: numericId,
              subjectId,
              isPrimary: false,
            })),
          });
        }
    }

    const updatedEmp = await this.safeQuery(() =>
      this.prisma.employee.update({
        where: { id: numericId },
        data: updateData,
      })
    );

    const fullEmpName = `${updatedEmp.lastName} ${updatedEmp.firstName}`.trim();
    if (
      data.hireOrderNumber !== undefined ||
      data.hireOrderDate !== undefined ||
      data.hireOrderFileUrl
    ) {
      if (updatedEmp.hireOrderNumber || resolvedHireOrderDocId) {
        await this.syncOrderFromEmployee(this.prisma, {
          employeeId: numericId,
          type: 'HIRE',
          number: updatedEmp.hireOrderNumber ?? undefined,
          title: `Приказ о приёме на работу: ${fullEmpName}`,
          orderDate: updatedEmp.hireOrderDate ?? updatedEmp.hireDate,
          effectiveDate: updatedEmp.hireDate,
          documentId: resolvedHireOrderDocId,
        });
      }
    }
    if (
      data.fireOrderNumber !== undefined ||
      data.fireOrderDate !== undefined ||
      data.fireOrderFileUrl
    ) {
      if (updatedEmp.fireOrderNumber || resolvedFireOrderDocId) {
        await this.syncOrderFromEmployee(this.prisma, {
          employeeId: numericId,
          type: 'FIRE',
          number: updatedEmp.fireOrderNumber ?? undefined,
          title: `Приказ об увольнении: ${fullEmpName}`,
          orderDate: updatedEmp.fireOrderDate ?? updatedEmp.fireDate ?? new Date(),
          effectiveDate: updatedEmp.fireDate ?? updatedEmp.fireOrderDate ?? null,
          documentId: resolvedFireOrderDocId,
        });
      }
    }

    return this.findById(numericId);
  }

  /**
   * Архивировать сотрудника (soft-delete)
   */
  async archive(id: number): Promise<void> {
    const numericId = this.validateNumericId(id);
    await this.findById(numericId);

    await this.safeQuery(() =>
      this.prisma.employee.update({
        where: { id: numericId },
        data: { status: 'ARCHIVED' },
      })
    );
  }

  /**
   * Восстановить сотрудника из архива в активные
   */
  async unarchive(id: number): Promise<void> {
    const numericId = this.validateNumericId(id);
    await this.findById(numericId);

    await this.safeQuery(() =>
      this.prisma.employee.update({
        where: { id: numericId },
        data: {
          status: 'ACTIVE',
          fireDate: null,
        },
      })
    );

    // Восстанавливаем связанную учетную запись пользователя, если была деактивирована
    await this.prisma.user.updateMany({
      where: { employeeId: numericId, deletedAt: { not: null } },
      data: { deletedAt: null },
    });
  }

  /**
   * Удалить сотрудника
   */
  async delete(id: number): Promise<void> {
    const numericId = this.validateNumericId(id);
    
    // Удаляем связанного пользователя
    await this.prisma.user.deleteMany({
      where: { employeeId: numericId },
    });

    await this.safeQuery(() =>
      this.prisma.employee.delete({ where: { id: numericId } })
    );
  }

  /**
   * Получить напоминания о медосмотрах и аттестациях
   */
  async getReminders(daysAhead: number = 30) {
    const futureDate = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);

    const [medicalCheckups, attestations] = await Promise.all([
      this.prisma.employee.findMany({
        where: {
          status: 'ACTIVE',
          fireDate: null,
          medicalCheckupDate: { lte: futureDate },
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          position: true,
          medicalCheckupDate: true,
        },
        orderBy: { medicalCheckupDate: 'asc' },
      }),
      this.prisma.employee.findMany({
        where: {
          status: 'ACTIVE',
          fireDate: null,
          attestationDate: { lte: futureDate },
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          position: true,
          attestationDate: true,
        },
        orderBy: { attestationDate: 'asc' },
      }),
    ]);

    const calcDaysUntil = (date: Date) => 
      Math.ceil((new Date(date).getTime() - Date.now()) / (24 * 60 * 60 * 1000));

    return {
      medicalCheckups: medicalCheckups.map((e) => ({
        ...e,
        daysUntil: calcDaysUntil(e.medicalCheckupDate!),
      })),
      attestations: attestations.map((e) => ({
        ...e,
        daysUntil: calcDaysUntil(e.attestationDate!),
      })),
    };
  }

  /**
   * Получить всех учителей (для выбора в формах)
   */
  async getTeachers() {
    return this.prisma.employee.findMany({
      where: {
        status: 'ACTIVE',
        fireDate: null,
        user: {
          role: { in: ['TEACHER', 'DIRECTOR', 'DEPUTY'] },
        },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        position: true,
      },
      orderBy: { lastName: 'asc' },
    });
  }

  // ======== Employee Documents Pipeline ========

  async getEmployeeDocuments(
    employeeId: number,
    filters?: { category?: StudentDocumentCategory; search?: string }
  ) {
    const numericId = this.validateNumericId(employeeId);
    const employee = await this.prisma.employee.findUnique({
      where: { id: numericId },
      select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
    });
    if (!employee) {
      throw new NotFoundError(this.modelName);
    }

    const where: Prisma.DocumentWhereInput = { employeeId: numericId };
    if (filters?.category) {
      where.category = filters.category;
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [documents, total, groupedCounts] = await Promise.all([
      this.prisma.document.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.document.count({ where: { employeeId: numericId } }),
      this.prisma.document.groupBy({
        by: ['category'],
        where: { employeeId: numericId },
        _count: { _all: true },
      }),
    ]);

    const byCategory: Record<string, number> = {};
    for (const row of groupedCounts) {
      const cat = row.category ?? 'OTHER';
      byCategory[cat] = (byCategory[cat] ?? 0) + row._count._all;
    }

    return {
      employee,
      documents,
      total,
      byCategory,
    };
  }

  async attachDocument(
    employeeId: number,
    data: {
      name: string;
      fileUrl: string;
      category?: StudentDocumentCategory;
      description?: string | null;
      fileSize?: number | null;
      fileType?: string | null;
      issueDate?: string | Date | null;
    }
  ) {
    const numericId = this.validateNumericId(employeeId);
    const employee = await this.prisma.employee.findUnique({ where: { id: numericId } });
    if (!employee) {
      throw new NotFoundError(this.modelName);
    }

    const parsedIssueDate = data.issueDate
      ? typeof data.issueDate === 'string'
        ? new Date(data.issueDate)
        : data.issueDate
      : new Date();

    return this.prisma.document.create({
      data: {
        employeeId: numericId,
        name: data.name.trim(),
        fileUrl: data.fileUrl,
        category: data.category || 'OTHER',
        description: data.description ? data.description.trim() : null,
        fileSize: data.fileSize ?? estimateSizeFromUrl(data.fileUrl),
        fileType: data.fileType ?? inferMimeTypeFromUrl(data.fileUrl),
        issueDate: parsedIssueDate,
      },
    });
  }

  async updateDocument(
    employeeId: number,
    documentId: number,
    data: {
      name?: string;
      fileUrl?: string;
      category?: StudentDocumentCategory;
      description?: string | null;
      fileSize?: number | null;
      fileType?: string | null;
      issueDate?: string | Date | null;
    }
  ) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, employeeId },
    });
    if (!doc) {
      throw new NotFoundError('Документ');
    }

    const updateData: Prisma.DocumentUpdateInput = {};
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

  async deleteDocument(employeeId: number, documentId: number) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, employeeId },
    });
    if (!doc) {
      throw new NotFoundError('Документ');
    }

    await this.prisma.$transaction([
      this.prisma.employee.updateMany({
        where: { id: employeeId, hireOrderDocId: documentId },
        data: { hireOrderDocId: null },
      }),
      this.prisma.employee.updateMany({
        where: { id: employeeId, fireOrderDocId: documentId },
        data: { fireOrderDocId: null },
      }),
      this.prisma.employeeContract.updateMany({
        where: { employeeId, documentId },
        data: { documentId: null },
      }),
      this.prisma.schoolOrder.updateMany({
        where: { employeeId, documentId },
        data: { documentId: null },
      }),
      this.prisma.document.delete({
        where: { id: documentId },
      }),
    ]);
  }

  private async syncOrderFromEmployee(
    db: Pick<typeof this.prisma, 'schoolOrder'>,
    params: {
      employeeId: number;
      type: 'HIRE' | 'FIRE';
      number?: string;
      title: string;
      orderDate: Date;
      effectiveDate?: Date | null;
      documentId?: number | null;
    }
  ) {
    const existingByDoc = params.documentId
      ? await db.schoolOrder.findUnique({ where: { documentId: params.documentId } })
      : null;
    const existingByType =
      existingByDoc ??
      (await db.schoolOrder.findFirst({
        where: { employeeId: params.employeeId, type: params.type },
        orderBy: [{ orderDate: 'desc' }, { id: 'desc' }],
      }));

    if (existingByType) {
      await db.schoolOrder.update({
        where: { id: existingByType.id },
        data: {
          ...(params.number ? { number: params.number.trim() } : {}),
          orderDate: params.orderDate,
          ...(params.effectiveDate !== undefined ? { effectiveDate: params.effectiveDate } : {}),
          ...(params.documentId && !existingByDoc ? { documentId: params.documentId } : {}),
        },
      });
      return;
    }

    await db.schoolOrder.create({
      data: {
        number: params.number?.trim() || 'Б/Н',
        title: params.title,
        type: params.type,
        status: 'SIGNED',
        orderDate: params.orderDate,
        effectiveDate: params.effectiveDate ?? null,
        signedAt: params.orderDate,
        employeeId: params.employeeId,
        documentId: params.documentId ?? null,
      },
    });
  }
}

export const EmployeeService = new EmployeeServiceClass();
