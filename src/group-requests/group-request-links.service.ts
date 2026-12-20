import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { GroupRequestStatus, Prisma } from '../generated/prisma/index.js';

import { PrismaService } from '../prisma/prisma.service.js';
import { MediaService } from '../media/media.service.js';

import { GROUP_REQUEST_LINK_CONFIG } from './group-request-link.constants.js';
import { preparePassengerList } from './group-request-passenger-list.js';

import {
  GroupRequestLinkAccessMode,
  GroupRequestLinkStatus,
} from './group-request-link.types.js';

const userSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

const groupRequestLinkSelect = {
  id: true,
  groupRequestId: true,
  expiresAt: true,

  revokedAt: true,
  revokedById: true,

  firstAccessedAt: true,
  lastAccessedAt: true,

  reactivationCount: true,
  lastReactivatedAt: true,
  lastReactivatedById: true,

  createdById: true,
  createdAt: true,
  updatedAt: true,

  createdBy: {
    select: userSelect,
  },

  revokedBy: {
    select: userSelect,
  },

  lastReactivatedBy: {
    select: userSelect,
  },
} satisfies Prisma.GroupRequestLinkSelect;

type GroupRequestLinkRecord = Prisma.GroupRequestLinkGetPayload<{
  select: typeof groupRequestLinkSelect;
}>;

type GroupRequestAccessContext = {
  status: GroupRequestStatus;
  informationCompletedAt: Date | null;
};

@Injectable()
export class GroupRequestLinksService {
  private readonly logger = new Logger(GroupRequestLinksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
  ) {}

  async access(token: string) {
    return this.runTransaction(async (tx) => {
      const { link, accessMode, now } = await this.resolvePublicLink(tx, token);
      const {
        informationCompletedAt,
        passengerListPublicId,
        passengerListUploadedAt,
        arrivalDate,
        departureDate,
        ...groupRequest
      } = link.groupRequest;

      await tx.groupRequestLink.update({
        where: { id: link.id },
        data: {
          firstAccessedAt: link.firstAccessedAt ?? now,
          lastAccessedAt: now,
        },
        select: { id: true },
      });

      return {
        accessMode,
        expiresAt: link.expiresAt,
        informationCompleted: informationCompletedAt !== null,
        passengerList: passengerListPublicId
          ? { uploadedAt: passengerListUploadedAt }
          : null,
        groupRequest: {
          ...groupRequest,
          arrivalDate: arrivalDate.toISOString().slice(0, 10),
          departureDate: departureDate?.toISOString().slice(0, 10) ?? null,
        },
      };
    });
  }

  async uploadPassengerList(token: string, file?: Express.Multer.File) {
    const requestId = await this.runTransaction(async (tx) => {
      const { link } = await this.resolvePublicLink(tx, token, true);
      return link.groupRequest.id;
    });

    const workbook = await preparePassengerList(file);
    const publicId = `group-request-files/${randomUUID()}.xlsx`;
    let saved: { previousPublicId: string | null; uploadedAt: Date };
    try {
      await this.media.uploadPrivateSpreadsheet(workbook, publicId);
      saved = await this.runTransaction(async (tx) => {
        const { link, now } = await this.resolvePublicLink(tx, token, true);
        await tx.groupRequest.update({
          where: { id: requestId },
          data: {
            passengerListPublicId: publicId,
            passengerListUploadedAt: now,
            status: GroupRequestStatus.INFORMATION_RECEIVED,
          },
          select: { id: true },
        });
        return {
          previousPublicId: link.groupRequest.passengerListPublicId,
          uploadedAt: now,
        };
      });
    } catch (error) {
      // A database connection failure can leave the commit outcome uncertain.
      await this.cleanupUnreferencedPassengerList(requestId, publicId);
      throw error;
    }

    await this.cleanupPassengerList(saved.previousPublicId);
    return {
      passengerList: { uploadedAt: saved.uploadedAt },
      status: GroupRequestStatus.INFORMATION_RECEIVED,
    };
  }

  async removePassengerList(token: string) {
    const removed = await this.runTransaction(async (tx) => {
      const { link } = await this.resolvePublicLink(tx, token, true);
      const { id, passengerListPublicId, status } = link.groupRequest;
      if (!passengerListPublicId) return { publicId: null, status };

      const updated = await tx.groupRequest.update({
        where: { id },
        data: {
          passengerListPublicId: null,
          passengerListUploadedAt: null,
          status: GroupRequestStatus.AWAITING_INFORMATION,
        },
        select: { status: true },
      });
      return { publicId: passengerListPublicId, status: updated.status };
    });

    await this.cleanupPassengerList(removed.publicId);
    return { passengerList: null, status: removed.status };
  }

  async getPassengerListDownload(id: number) {
    const request = await this.prisma.groupRequest.findUnique({
      where: { id },
      select: { passengerListPublicId: true, passengerListUploadedAt: true },
    });
    if (!request?.passengerListPublicId) {
      throw new NotFoundException('Passenger list not found');
    }
    const expiresAt = new Date((Math.floor(Date.now() / 1000) + 60) * 1000);
    return {
      url: this.media.privateSpreadsheetDownloadUrl(
        request.passengerListPublicId,
        expiresAt,
      ),
      uploadedAt: request.passengerListUploadedAt,
      expiresAt,
    };
  }

  async confirmPassengerList(id: number, userId: number, uploadedAt: Date) {
    return this.runTransaction(async (tx) => {
      const request = await this.lockGroupRequest(tx, id);
      this.ensureCanManageAccess(request);
      if (request.passengerListUploadedAt?.getTime() !== uploadedAt.getTime()) {
        throw new ConflictException(
          'The passenger list has changed. Review the current file',
        );
      }
      if (request.informationCompletedAt) {
        return { informationCompletedAt: request.informationCompletedAt };
      }

      return tx.groupRequest.update({
        where: { id },
        data: {
          informationCompletedAt: new Date(),
          informationCompletedById: userId,
          updatedById: userId,
        },
        select: { informationCompletedAt: true },
      });
    });
  }

  private async cleanupUnreferencedPassengerList(id: number, publicId: string) {
    try {
      const request = await this.prisma.groupRequest.findUnique({
        where: { id },
        select: { passengerListPublicId: true },
      });
      if (request?.passengerListPublicId !== publicId) {
        await this.cleanupPassengerList(publicId);
      }
    } catch {
      this.logger.warn(
        `Could not verify passenger list reference for cleanup: ${publicId}`,
      );
    }
  }

  private async cleanupPassengerList(publicId: string | null) {
    if (!publicId) return;
    try {
      await this.media.deletePrivateSpreadsheet(publicId);
    } catch {
      this.logger.warn(
        `Cloudinary passenger list requires cleanup: ${publicId}`,
      );
    }
  }

  private async resolvePublicLink(
    tx: Prisma.TransactionClient,
    token: string,
    requireEditable = false,
  ) {
    const tokenHash = this.hashToken(token);
    const target = await tx.groupRequestLink.findUnique({
      where: { tokenHash },
      select: { groupRequestId: true },
    });

    if (!target) {
      throw new NotFoundException('Group request link is unavailable');
    }

    // Serialize access with link rotation, revocation and reactivation.
    await this.lockGroupRequest(tx, target.groupRequestId);

    const link = await tx.groupRequestLink.findUniqueOrThrow({
      where: { tokenHash },
      select: {
        id: true,
        revokedAt: true,
        expiresAt: true,
        firstAccessedAt: true,
        groupRequest: {
          select: {
            id: true,
            fullName: true,
            estimatedPassengers: true,
            arrivalDate: true,
            departureDate: true,
            status: true,
            informationCompletedAt: true,
            passengerListPublicId: true,
            passengerListUploadedAt: true,
            activityType: { select: { nameEs: true, nameEn: true } },
          },
        },
      },
    });

    const now = new Date();
    const accessMode = this.resolveAccessMode(
      this.resolveStatus(link, now),
      link.groupRequest,
    );

    if (accessMode === GroupRequestLinkAccessMode.BLOCKED) {
      throw new NotFoundException('Group request link is unavailable');
    }

    if (requireEditable && accessMode !== GroupRequestLinkAccessMode.EDITABLE) {
      throw new ConflictException('The group request is read-only');
    }

    return { link, accessMode, now };
  }

  // ==================================================
  // GENERATE LINK
  // ==================================================

  async generate(groupRequestId: number, userId: number) {
    return this.runTransaction(async (tx) => {
      const groupRequest = await this.lockGroupRequest(tx, groupRequestId);

      this.ensureCanManageAccess(groupRequest);

      const now = new Date();

      const token = randomBytes(GROUP_REQUEST_LINK_CONFIG.TOKEN_BYTES).toString(
        'base64url',
      );

      const tokenHash = this.hashToken(token);
      const expiresAt = this.calculateExpiration(now);

      // Revoke previous links.
      await tx.groupRequestLink.updateMany({
        where: {
          groupRequestId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          revokedById: userId,
        },
      });

      const link = await tx.groupRequestLink.create({
        data: {
          groupRequestId,
          tokenHash,
          expiresAt,
          createdById: userId,
        },
        select: groupRequestLinkSelect,
      });

      // Move the request to information collection.
      if (
        groupRequest.status === GroupRequestStatus.PENDING ||
        groupRequest.status === GroupRequestStatus.CONTACTED
      ) {
        await tx.groupRequest.update({
          where: {
            id: groupRequestId,
          },
          data: {
            status: GroupRequestStatus.AWAITING_INFORMATION,
            updatedById: userId,
          },
        });
      }

      // The original token is returned only once.
      return {
        ...this.toResponse(link, groupRequest, now),
        token,
      };
    });
  }

  // ==================================================
  // LIST LINKS
  // ==================================================

  async findAll(groupRequestId: number) {
    const groupRequest = await this.prisma.groupRequest.findUnique({
      where: {
        id: groupRequestId,
      },
      select: {
        status: true,
        informationCompletedAt: true,
      },
    });

    if (!groupRequest) {
      throw new NotFoundException('Group request not found');
    }

    const links = await this.prisma.groupRequestLink.findMany({
      where: {
        groupRequestId,
      },
      select: groupRequestLinkSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    const now = new Date();

    return links.map((link) => this.toResponse(link, groupRequest, now));
  }

  // ==================================================
  // REACTIVATE LINK
  // ==================================================

  async reactivate(groupRequestId: number, linkId: number, userId: number) {
    return this.runTransaction(async (tx) => {
      const groupRequest = await this.lockGroupRequest(tx, groupRequestId);

      this.ensureCanManageAccess(groupRequest);

      const link = await this.findLink(tx, groupRequestId, linkId);

      const now = new Date();
      const status = this.resolveStatus(link, now);

      if (status === GroupRequestLinkStatus.REVOKED) {
        throw new ConflictException('Revoked links cannot be reactivated');
      }

      if (status === GroupRequestLinkStatus.ACTIVE) {
        throw new ConflictException('The link is still active');
      }

      const activeLink = await tx.groupRequestLink.findFirst({
        where: {
          groupRequestId,
          id: {
            not: linkId,
          },
          revokedAt: null,
          expiresAt: {
            gt: now,
          },
        },
        select: {
          id: true,
        },
      });

      if (activeLink) {
        throw new ConflictException('Another active link already exists');
      }

      const updatedLink = await tx.groupRequestLink.update({
        where: {
          id: linkId,
        },
        data: {
          expiresAt: this.calculateExpiration(now),

          reactivationCount: {
            increment: 1,
          },

          lastReactivatedAt: now,
          lastReactivatedById: userId,
        },
        select: groupRequestLinkSelect,
      });

      return this.toResponse(updatedLink, groupRequest, now);
    });
  }

  // ==================================================
  // REVOKE LINK
  // ==================================================

  async revoke(groupRequestId: number, linkId: number, userId: number) {
    return this.runTransaction(async (tx) => {
      const groupRequest = await this.lockGroupRequest(tx, groupRequestId);

      const link = await this.findLink(tx, groupRequestId, linkId);

      const now = new Date();

      if (link.revokedAt) {
        return this.toResponse(link, groupRequest, now);
      }

      const updatedLink = await tx.groupRequestLink.update({
        where: {
          id: linkId,
        },
        data: {
          revokedAt: now,
          revokedById: userId,
        },
        select: groupRequestLinkSelect,
      });

      return this.toResponse(updatedLink, groupRequest, now);
    });
  }

  // ==================================================
  // LOCK GROUP REQUEST
  // ==================================================

  private async lockGroupRequest(
    tx: Prisma.TransactionClient,
    groupRequestId: number,
  ) {
    const rows = await tx.$queryRaw<Array<{ id: number }>>`
      SELECT id
      FROM group_requests
      WHERE id = ${groupRequestId}
      FOR UPDATE
    `;

    if (!rows.length) {
      throw new NotFoundException('Group request not found');
    }

    return tx.groupRequest.findUniqueOrThrow({
      where: {
        id: groupRequestId,
      },
      select: {
        id: true,
        status: true,
        informationCompletedAt: true,
        passengerListUploadedAt: true,
      },
    });
  }

  // ==================================================
  // FIND LINK
  // ==================================================

  private async findLink(
    tx: Prisma.TransactionClient,
    groupRequestId: number,
    linkId: number,
  ) {
    const link = await tx.groupRequestLink.findFirst({
      where: {
        id: linkId,
        groupRequestId,
      },
      select: groupRequestLinkSelect,
    });

    if (!link) {
      throw new NotFoundException('Group request link not found');
    }

    return link;
  }

  // ==================================================
  // VALIDATE GROUP REQUEST
  // ==================================================

  private ensureCanManageAccess(groupRequest: GroupRequestAccessContext): void {
    if (groupRequest.status === GroupRequestStatus.CANCELLED) {
      throw new ConflictException('The group request has been cancelled');
    }
  }

  // ==================================================
  // TOKEN HELPERS
  // ==================================================

  private hashToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  private calculateExpiration(from: Date): Date {
    return new Date(from.getTime() + GROUP_REQUEST_LINK_CONFIG.VALIDITY_MS);
  }

  // ==================================================
  // RESOLVE LINK STATUS
  // ==================================================

  private resolveStatus(
    link: Pick<GroupRequestLinkRecord, 'revokedAt' | 'expiresAt'>,
    now: Date,
  ): GroupRequestLinkStatus {
    if (link.revokedAt) {
      return GroupRequestLinkStatus.REVOKED;
    }

    if (link.expiresAt.getTime() <= now.getTime()) {
      return GroupRequestLinkStatus.EXPIRED;
    }

    return GroupRequestLinkStatus.ACTIVE;
  }

  // ==================================================
  // RESOLVE ACCESS MODE
  // ==================================================

  private resolveAccessMode(
    status: GroupRequestLinkStatus,
    groupRequest: GroupRequestAccessContext,
  ): GroupRequestLinkAccessMode {
    if (
      status !== GroupRequestLinkStatus.ACTIVE ||
      groupRequest.status === GroupRequestStatus.CANCELLED
    ) {
      return GroupRequestLinkAccessMode.BLOCKED;
    }

    if (
      groupRequest.informationCompletedAt ||
      groupRequest.status === GroupRequestStatus.COMPLETED
    ) {
      return GroupRequestLinkAccessMode.READ_ONLY;
    }

    return GroupRequestLinkAccessMode.EDITABLE;
  }

  // ==================================================
  // RESPONSE MAPPING
  // ==================================================

  private toResponse(
    link: GroupRequestLinkRecord,
    groupRequest: GroupRequestAccessContext,
    now: Date,
  ) {
    const status = this.resolveStatus(link, now);

    const accessMode = this.resolveAccessMode(status, groupRequest);

    return {
      ...link,
      status,
      accessMode,

      canReactivate:
        status === GroupRequestLinkStatus.EXPIRED &&
        groupRequest.status !== GroupRequestStatus.CANCELLED,

      canRevoke: status !== GroupRequestLinkStatus.REVOKED,
    };
  }

  // ==================================================
  // TRANSACTION HELPER
  // ==================================================

  private async runTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (
      let attempt = 1;
      attempt <= GROUP_REQUEST_LINK_CONFIG.MAX_TRANSACTION_ATTEMPTS;
      attempt++
    ) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        });
      } catch (error) {
        const retryable =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034';

        if (
          !retryable ||
          attempt === GROUP_REQUEST_LINK_CONFIG.MAX_TRANSACTION_ATTEMPTS
        ) {
          throw error;
        }
      }
    }

    throw new ConflictException('Unable to complete link operation');
  }
}
