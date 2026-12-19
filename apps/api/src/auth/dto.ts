import { IsBoolean, IsOptional, IsString, IsUUID, Length, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsUUID() tenantId!: string;
  @IsString() @MaxLength(120) username!: string;
  @IsString() @MinLength(1) @MaxLength(200) password!: string;
}
export class CreateUserDto {
  @IsString() @Length(3, 80) username!: string;
  @IsString() @Length(2, 160) displayName!: string;
  @IsString() @Length(10, 200) password!: string;
  @IsString() @Length(3, 40) roleCode!: string;
  @IsOptional() @IsUUID() branchId?: string;
}
export class UpdateUserDto {
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @Length(10, 200) password?: string;
  @IsOptional() @IsString() @Length(3, 40) roleCode?: string;
  @IsOptional() @IsUUID() branchId?: string | null;
}
