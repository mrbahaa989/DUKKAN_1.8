import { Matches, IsString, Length } from 'class-validator';

export class CreateBranchDto {
  @IsString() @Length(2, 160) name!: string;
  @IsString() @Length(2, 30) @Matches(/^[A-Za-z0-9_-]+$/) code!: string;
}
