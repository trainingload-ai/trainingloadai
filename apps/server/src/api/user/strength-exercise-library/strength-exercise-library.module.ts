import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { UserQueryModule } from '../user-query.module';
import { StrengthExerciseLibraryController } from './strength-exercise-library.controller';
import { StrengthExerciseLibraryService } from './strength-exercise-library.service';

@Module({
  imports: [PrismaModule, UserQueryModule],
  controllers: [StrengthExerciseLibraryController],
  providers: [StrengthExerciseLibraryService],
})
export class StrengthExerciseLibraryModule {}
