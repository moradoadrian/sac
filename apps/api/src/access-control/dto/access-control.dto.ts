import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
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
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  AccessPointType,
  VehicleType,
} from '@sac/shared-types';
import { ToOptionalBoolean } from '../../common/dto/transformers';
import { CreateVisitorDto } from '../../visitors/dto/visitors.dto';

const PLATE_REGEX = /^[A-Za-z0-9-\s]{4,20}$/;

export class RegisterQrEntryDto {
  @ApiProperty({
    description: 'Token QR escaneado o capturado manualmente (nunca se guarda en logs ni en texto plano)',
  })
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  token!: string;

  @ApiProperty({ description: 'Punto de acceso donde se registra la entrada' })
  @IsUUID()
  accessPointId!: string;

  @ApiPropertyOptional({ description: 'Vehículo registrado asociado opcionalmente' })
  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @ApiPropertyOptional({ example: 'ABC-123-D', description: 'Placas observadas en caseta' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(PLATE_REGEX, {
    message: 'Las placas deben contener entre 4 y 20 caracteres alfanuméricos o guiones',
  })
  licensePlate?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RegisterExitDto {
  @ApiProperty({ description: 'ID del evento de entrada autorizada pendiente de salida' })
  @IsUUID()
  entryEventId!: string;

  @ApiProperty({ description: 'Punto de acceso donde se registra la salida' })
  @IsUUID()
  accessPointId!: string;

  @ApiPropertyOptional({ example: 'ABC-123-D' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(PLATE_REGEX, {
    message: 'Las placas deben contener entre 4 y 20 caracteres alfanuméricos o guiones',
  })
  licensePlate?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RegisterManualEntryDto {
  @ApiProperty({ description: 'Punto de acceso donde ocurre el ingreso manual' })
  @IsUUID()
  accessPointId!: string;

  @ApiProperty({ description: 'Vivienda destino dentro del residencial activo' })
  @IsUUID()
  propertyId!: string;

  @ApiPropertyOptional({ description: 'Visitante existente (alternativa a newVisitor)' })
  @IsOptional()
  @IsUUID()
  visitorId?: string;

  @ApiPropertyOptional({
    type: CreateVisitorDto,
    description: 'Registrar visitante nuevo inline sin crear invitaciones ficticias',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateVisitorDto)
  newVisitor?: CreateVisitorDto;

  @ApiProperty({
    example: 'Autorización telefónica confirmada con el propietario de Casa A-101',
    description: 'Motivo o justificación obligatoria de la autorización manual',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5, { message: 'El motivo de autorización manual debe tener al menos 5 caracteres' })
  @MaxLength(500)
  manualJustification!: string;

  @ApiPropertyOptional({ description: 'Vehículo registrado opcional' })
  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @ApiPropertyOptional({ example: 'XYZ-789-A' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(PLATE_REGEX, {
    message: 'Las placas deben contener entre 4 y 20 caracteres alfanuméricos o guiones',
  })
  licensePlate?: string;

  @ApiPropertyOptional({ enum: VehicleType })
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @ApiPropertyOptional({ example: 'Nissan' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  vehicleBrand?: string;

  @ApiPropertyOptional({ example: 'Versa' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  vehicleModel?: string;

  @ApiPropertyOptional({ example: 'Gris' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  vehicleColor?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class QueryAccessPointsDto {
  @ApiPropertyOptional({ description: 'Incluir puntos de acceso inactivos' })
  @IsOptional()
  @ToOptionalBoolean()
  includeInactive?: boolean;

  @ApiPropertyOptional({ description: 'Filtrar por estado activo/inactivo explícito' })
  @IsOptional()
  @ToOptionalBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: AccessPointType })
  @IsOptional()
  @IsEnum(AccessPointType)
  type?: AccessPointType;

  @ApiPropertyOptional({ description: 'Buscar por nombre, código o descripción' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class QueryInsideVisitorsDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Buscar por nombre de visitante, vivienda o placas' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accessPointId?: string;
}

export class QueryAccessEventsDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Buscar por visitante, vivienda, placas o motivo' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: AccessDirection })
  @IsOptional()
  @IsEnum(AccessDirection)
  direction?: AccessDirection;

  @ApiPropertyOptional({ enum: AccessMethod })
  @IsOptional()
  @IsEnum(AccessMethod)
  method?: AccessMethod;

  @ApiPropertyOptional({ enum: AccessEventResult })
  @IsOptional()
  @IsEnum(AccessEventResult)
  result?: AccessEventResult;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  visitorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accessPointId?: string;

  @ApiPropertyOptional({ description: 'Fecha/hora inicial ISO 8601' })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({ description: 'Fecha/hora final ISO 8601' })
  @IsOptional()
  @IsDateString()
  dateTo?: string;
}

export class QueryAdminAccessEventsDto extends QueryAccessEventsDto {
  @ApiPropertyOptional({
    description: 'Filtro opcional de residencial (aplicable únicamente a SUPERADMIN en alcance global)',
  })
  @IsOptional()
  @IsUUID()
  residentialId?: string;
}

export class QueryResidentAccessHistoryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Buscar por nombre de visitante o placas' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por una vivienda propia autorizada (validada siempre en backend)',
  })
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiPropertyOptional({ enum: AccessDirection })
  @IsOptional()
  @IsEnum(AccessDirection)
  direction?: AccessDirection;

  @ApiPropertyOptional({ enum: AccessMethod })
  @IsOptional()
  @IsEnum(AccessMethod)
  method?: AccessMethod;

  @ApiPropertyOptional({ description: 'Fecha/hora inicial ISO 8601' })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({ description: 'Fecha/hora final ISO 8601' })
  @IsOptional()
  @IsDateString()
  dateTo?: string;
}
