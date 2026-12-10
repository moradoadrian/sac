import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MembershipStatus, RoleCode } from '@sac/shared-types';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEmail,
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
} from 'class-validator';
import { ToOptionalBoolean } from '../../common/dto/transformers';

export class CreateUserDto {
  @ApiProperty({ example: 'residente@ejemplo.com' })
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'SacUser#2026' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'La contraseña debe incluir mayúsculas, minúsculas y al menos un número',
  })
  password: string;

  @ApiProperty({ example: 'Roberto' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  firstName: string;

  @ApiProperty({ example: 'Díaz' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  lastName: string;

  @ApiPropertyOptional({ example: '+52 477 222 3344' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({
    description: 'Solo considerado para SUPERADMIN. Para ADMIN siempre usa su residencial activo.',
  })
  @IsOptional()
  @IsUUID('4')
  residentialId?: string;

  @ApiPropertyOptional({
    enum: [RoleCode.ADMIN, RoleCode.RESIDENT, RoleCode.GUARD],
    isArray: true,
    example: [RoleCode.RESIDENT],
  })
  @IsOptional()
  @IsArray()
  @IsEnum(RoleCode, { each: true })
  roles?: RoleCode[];
}

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}

export class ToggleUserStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}

export class AssignUserMembershipDto {
  @ApiPropertyOptional({
    description: 'Solo considerado para SUPERADMIN. Para ADMIN siempre usa el residencial activo.',
  })
  @IsOptional()
  @IsUUID('4')
  residentialId?: string;

  @ApiProperty({
    enum: [RoleCode.ADMIN, RoleCode.RESIDENT, RoleCode.GUARD],
    isArray: true,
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

export class QueryUsersDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: RoleCode })
  @IsOptional()
  @IsEnum(RoleCode)
  role?: RoleCode;

  @ApiPropertyOptional()
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  isActive?: boolean;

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
