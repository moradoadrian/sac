import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PermissionCode } from '@sac/shared-types';
import {
  CurrentUser,
  RequirePermissions,
  RequireTenant,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreateInvitationDto,
  QueryInvitationsDto,
  RevokeInvitationDto,
  ValidateQrInvitationDto,
} from './dto/invitations.dto';
import { InvitationsService } from './invitations.service';

@ApiTags('Invitations')
@ApiCookieAuth('sac_access_token')
@RequireTenant()
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post()
  @RequirePermissions(PermissionCode.INVITATIONS_CREATE)
  @ApiOperation({
    summary:
      'Crea una invitación QR segura (entrega el token original una única vez y almacena solo su hash SHA-256)',
  })
  create(@Body() dto: CreateInvitationDto, @CurrentUser() actor: RequestUser) {
    return this.invitationsService.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.INVITATIONS_READ)
  @ApiOperation({ summary: 'Consulta invitaciones del residencial activo con filtros y paginación' })
  findAll(@Query() query: QueryInvitationsDto, @CurrentUser() actor: RequestUser) {
    return this.invitationsService.findAll(query, actor);
  }

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @RequirePermissions(PermissionCode.INVITATIONS_VALIDATE)
  @ApiOperation({
    summary:
      'Valida de forma atómica un token QR en PostgreSQL (rate-limited, sin exponer información interna)',
  })
  validate(@Body() dto: ValidateQrInvitationDto, @CurrentUser() actor: RequestUser) {
    return this.invitationsService.validateQr(dto, actor);
  }

  @Get(':id')
  @RequirePermissions(PermissionCode.INVITATIONS_READ)
  @ApiOperation({ summary: 'Obtiene el detalle y bitácora de eventos de una invitación' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.invitationsService.findOne(id, actor);
  }

  @Get(':id/qr')
  @RequirePermissions(PermissionCode.INVITATIONS_READ)
  @ApiOperation({
    summary: 'Obtiene metadatos seguros del QR (nunca expone el hash ni almacena el token plano)',
  })
  getQrMeta(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.invitationsService.getQrMetadata(id, actor);
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PermissionCode.INVITATIONS_REVOKE)
  @ApiOperation({ summary: 'Revoca una invitación e invalida inmediatamente sus tokens QR' })
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RevokeInvitationDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.invitationsService.revoke(id, dto, actor);
  }

  @Post(':id/regenerate-qr')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PermissionCode.INVITATIONS_CREATE)
  @ApiOperation({
    summary: 'Invalida tokens previos y emite un nuevo token QR seguro (entregado una sola vez)',
  })
  regenerateQr(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.invitationsService.regenerateQr(id, actor);
  }
}
