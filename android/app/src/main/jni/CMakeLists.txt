# Native build for libappmodules.so: React Native's default app setup
# (react-native/ReactAndroid/cmake-utils/default-app-setup/CMakeLists.txt) with a
# cap on parallel compiler jobs, so the release build fits an EAS "medium"
# Android builder (4 vCPUs, 15.6 GB RAM, no swap).
#
# Since Expo SDK 58 (React Native 0.88) every EAS build sat in
# :app:buildCMakeRelWithDebInfo for 15-30 minutes until the Gradle daemon was
# killed for memory (on SDK 57 this step took about 3 minutes). This build
# compiles the C++ codegen of every autolinked library (screens, svg,
# gesture-handler, safe-area-context, skia, ...) with debug info, and Ninja
# runs up to vCPUs+2 compiler jobs per ABI while Gradle builds the ABIs and
# other native libraries in parallel.

cmake_minimum_required(VERSION 3.13)

project(appmodules)

# At most 2 compile jobs and 1 link job at a time per ABI. Set before any target
# exists so every target below, including the autolinked add_subdirectory ones,
# picks them up.
set_property(GLOBAL APPEND PROPERTY JOB_POOLS connect_compile=2 connect_link=1)
set(CMAKE_JOB_POOL_COMPILE connect_compile)
set(CMAKE_JOB_POOL_LINK connect_link)

include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)
