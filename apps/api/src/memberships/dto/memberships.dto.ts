import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MembershipStatus, RoleCode } from '@sac/shared-types';
import {
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class CreateMembershipDto {
  @ApiPropertyOptional({ description: 'UUID de usuario existente (alternativa a email)' })
  @IsOptional()
  @IsUUID('4')
  userId?: string;

  @ApiPropertyOptional({ description: 'Correo de usuario existente para asociar al residencial' })
  @IsOptional()
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  email?: string;

  @ApiPropertyOptional({
    description: 'Solo considerado para SUPERADMIN. Para ADMIN siempre aplica al residencial activo.',
  })
  @IsOptional()
  @IsUUID('4')
  residentialId?: string;

  @ApiProperty({
    enum: [RoleCode.ADMIN, RoleCode.RESIDENT, RoleCode.GUARD],
    isArray: true,
    example: [RoleCode.GUARD],
  })
  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(RoleCode, { each: true })
  roles: RoleCode[];

  @ApiPropertyOptional({ enum: MembershipStatus, default: MembershipStatus.ACTIVE })
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;
}

export class UpdateMembershipDto {
  @ApiPropertyOptional({
    enum: [RoleCode.ADMIN, RoleCode.RESIDENT, RoleCode.GUARD],
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(RoleCode, { each: true })
  roles?: RoleCode[];

  @ApiPropertyOptional({ enum: MembershipStatus })
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;
}

export class QueryMembershipsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: MembershipStatus })
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;

  @ApiPropertyOptional({ enum: RoleCode })
  @IsOptional()
  @IsEnum(RoleCode)
  role?: RoleCode;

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
