# SAM copies CodeUri to a scratch directory and runs make there.
# The script path is resolved from this Makefile, which stays in the repository.
ifeq ($(OS),Windows_NT)
SHELL := cmd.exe
.SHELLFLAGS := /c
endif

ROOT := $(abspath $(dir $(lastword $(MAKEFILE_LIST)))../..)
SCRIPT := $(ROOT)/scripts/package-api.mjs

.PHONY: build-ApiFunction build-EmailWorkerFunction build-PushWorkerFunction

build-ApiFunction:
	node "$(SCRIPT)" "$(ARTIFACTS_DIR)" api

build-EmailWorkerFunction:
	node "$(SCRIPT)" "$(ARTIFACTS_DIR)" email

build-PushWorkerFunction:
	node "$(SCRIPT)" "$(ARTIFACTS_DIR)" push
