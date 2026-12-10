import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { InvitationStatus, InvitationType, VehicleType } from '@sac/shared-types';
import { CreateVisitorDto } from '../../visitors/dto/visitors.dto';
import { LICENSE_PLATE_REGEX } from '../../vehicles/dto/vehicles.dto';

export class InvitationVehicleInputDto {
  @ApiProperty({ example: 'GTO-555-Z' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(20)
  @Matches(LICENSE_PLATE_REGEX, {
    message: 'Formato de placa inválido (4 a 20 caracteres alfanuméricos o guiones)',
  })
  licensePlate: string;

  @ApiPropertyOptional({ enum: VehicleType })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @ApiPropertyOptional({ example: 'Volkswagen' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  brand?: string;

  @ApiPropertyOptional({ example: 'Jetta' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  model?: string;

  @ApiPropertyOptional({ example: 'Negro' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  color?: string;
}

export class CreateInvitationDto {
  @ApiProperty({ description: 'UUID de la vivienda dentro del residencial activo' })
  @IsUUID('4')
  propertyId: string;

  @ApiPropertyOptional({ description: 'UUID de visitante existente (alternativa a newVisitor)' })
  @IsOptional()
  @IsUUID('4')
  visitorId?: string;

  @ApiPropertyOptional({
    type: CreateVisitorDto,
    description: 'Registrar visitante nuevo en la misma transacción',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateVisitorDto)
  newVisitor?: CreateVisitorDto;

  @ApiPropertyOptional({
    description:
      'Solo para ADMIN/SUPERADMIN al emitir en nombre de un residente. Para RESIDENT se ignora/rechaza si difiere.',
  })
  @IsOptional()
  @IsUUID('4')
  residentUserId?: string;

  @ApiPropertyOptional({ enum: InvitationType, default: InvitationType.SINGLE_USE })
  @IsOptional()
  @IsEnum(InvitationType)
  type?: InvitationType = InvitationType.SINGLE_USE;

  @ApiProperty({ example: '2026-12-10T18:00:00.000Z' })
  @IsDateString()
  validFrom: string;

  @ApiProperty({ example: '2026-12-11T06:00:00.000Z' })
  @IsDateString()
  validUntil: string;

  @ApiPropertyOptional({
    default: 1,
    description: 'Para SINGLE_USE siempre es 1; para MULTIPLE_USE entre 2 y 50',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  maxEntries?: number = 1;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  companionsCount?: number = 0;

  @ApiPropertyOptional({ example: 'Visita familiar' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  purpose?: string;

  @ApiPropertyOptional({ example: 'Llega por caseta norte' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ type: InvitationVehicleInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => InvitationVehicleInputDto)
  vehicle?: InvitationVehicleInputDto;
}

export class RevokeInvitationDto {
  @ApiPropertyOptional({ example: 'Visita cancelada por el residente' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ValidateQrInvitationDto {
  @ApiProperty({ description: 'Token opaco escaneado desde el código QR' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(16, { message: 'Token QR inválido' })
  @MaxLength(256, { message: 'Token QR inválido' })
  token: string;

  @ApiPropertyOptional({
    default: true,
    description: 'Indica si la validación consume un uso de la invitación (true por defecto)',
  })
  @IsOptional()
  @IsBoolean()
  consume?: boolean = true;
}

export class QueryInvitationsDto {
  @ApiPropertyOptional({ description: 'Búsqueda por visitante, vivienda o motivo' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: InvitationStatus })
  @IsOptional()
  @IsEnum(InvitationStatus)
  status?: InvitationStatus;

  @ApiPropertyOptional({ enum: InvitationType })
  @IsOptional()
  @IsEnum(InvitationType)
  type?: InvitationType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  propertyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  visitorId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
